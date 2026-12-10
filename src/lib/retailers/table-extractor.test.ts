import { describe, it, expect } from "vitest";
import { TableChartExtractor } from "./table-extractor";

describe("TableChartExtractor", () => {
  it("extracts a horizontal size table with body measurement ranges in cm", () => {
    const html = `
      <html>
        <body>
          <h2>Size Guide (cm)</h2>
          <table>
            <thead>
              <tr>
                <th>Size</th>
                <th>Chest</th>
                <th>Waist</th>
                <th>Hips</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>S</td>
                <td>88-92</td>
                <td>76-80</td>
                <td>92-96</td>
              </tr>
              <tr>
                <td>M</td>
                <td>96-100</td>
                <td>84-88</td>
                <td>100-104</td>
              </tr>
              <tr>
                <td>L</td>
                <td>104-108</td>
                <td>92-96</td>
                <td>108-112</td>
              </tr>
            </tbody>
          </table>
        </body>
      </html>
    `;

    const chart = TableChartExtractor.extractFromHtml(html, "top", "https://example.com/item");
    expect(chart).not.toBeNull();
    expect(chart!.sizes).toHaveLength(3);
    expect(chart!.sizes[0].label).toBe("S");
    expect(chart!.sizes[0].bodyRanges?.chest).toEqual({ min: 88, max: 92 });
    expect(chart!.sizes[1].label).toBe("M");
    expect(chart!.sizes[1].bodyRanges?.chest).toEqual({ min: 96, max: 100 });
    expect(chart!.provenance.extractionMethod).toBe("html_table");
  });

  it("extracts a vertical / transposed size table in inches and normalizes to cm", () => {
    const html = `
      <html>
        <body>
          <div class="size-chart">
            <p>Measurements in inches</p>
            <table>
              <tr>
                <th>Measurement</th>
                <th>S</th>
                <th>M</th>
                <th>L</th>
              </tr>
              <tr>
                <td>Chest</td>
                <td>36 - 38</td>
                <td>40 - 42</td>
                <td>44 - 46</td>
              </tr>
              <tr>
                <td>Waist</td>
                <td>30 - 32</td>
                <td>34 - 36</td>
                <td>38 - 40</td>
              </tr>
            </table>
          </div>
        </body>
      </html>
    `;

    const chart = TableChartExtractor.extractFromHtml(html, "top", "https://example.com/item");
    expect(chart).not.toBeNull();
    expect(chart!.sizes).toHaveLength(3);
    expect(chart!.sizes[0].label).toBe("S");
    // 36 in -> 91.44 cm, 38 in -> 96.52 cm
    expect(chart!.sizes[0].bodyRanges?.chest?.min).toBeCloseTo(91.44, 1);
    expect(chart!.sizes[0].bodyRanges?.chest?.max).toBeCloseTo(96.52, 1);
    expect(chart!.unit).toBe("cm");
    expect(chart!.originalUnit).toBe("in");
  });

  it("correctly identifies flat_width semantics from headers and doubles values", () => {
    const html = `
      <html>
        <body>
          <h3>Garment Specifications (Laid Flat, cm)</h3>
          <table>
            <tr>
              <th>Size</th>
              <th>Pit to Pit</th>
              <th>Length</th>
            </tr>
            <tr>
              <td>M</td>
              <td>54</td>
              <td>72</td>
            </tr>
            <tr>
              <td>L</td>
              <td>58</td>
              <td>74</td>
            </tr>
          </table>
        </body>
      </html>
    `;

    const chart = TableChartExtractor.extractFromHtml(html, "top", "https://example.com/item");
    expect(chart).not.toBeNull();
    expect(chart!.type).toBe("garment_measures");
    expect(chart!.sizes).toHaveLength(2);
    // 54cm flat pit-to-pit doubled to 108cm circumference
    expect(chart!.sizes[0].garmentMeasures?.chest).toBe(108);
    expect(chart!.sizes[0].garmentMeasureSemantics?.chest).toBe("flat_width");
    // Length is not doubled
    expect(chart!.sizes[0].garmentMeasures?.length).toBe(72);
  });

  it("handles tables with colspan in header rows without cell misalignment", () => {
    const html = `
      <html>
        <body>
          <table>
            <thead>
              <tr>
                <th rowspan="2">Size</th>
                <th colspan="2">Chest</th>
                <th colspan="2">Waist</th>
              </tr>
              <tr>
                <th>in</th>
                <th>cm</th>
                <th>in</th>
                <th>cm</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>S</td>
                <td>36</td>
                <td>91</td>
                <td>30</td>
                <td>76</td>
              </tr>
              <tr>
                <td>M</td>
                <td>40</td>
                <td>102</td>
                <td>34</td>
                <td>86</td>
              </tr>
            </tbody>
          </table>
        </body>
      </html>
    `;

    const chart = TableChartExtractor.extractFromHtml(html, "top", "https://example.com/item");
    expect(chart).not.toBeNull();
    expect(chart!.sizes).toHaveLength(2);
    expect(chart!.sizes[0].label).toBe("S");
    // Should prioritize the CM column (91cm) directly without double conversion
    expect(chart!.sizes[0].bodyRanges?.chest?.min).toBe(91);
    expect(chart!.sizes[0].bodyRanges?.waist?.min).toBe(76);
  });

  it("ignores shipping, delivery, and payment tables even if words match", () => {
    const html = `
      <html>
        <body>
          <table class="shipping-rates-table">
            <thead>
              <tr>
                <th>Shipping Method</th>
                <th>Estimated Delivery</th>
                <th>Rate</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Standard Ground</td>
                <td>3-5 Days</td>
                <td>$5.99</td>
              </tr>
            </tbody>
          </table>
        </body>
      </html>
    `;

    const chart = TableChartExtractor.extractFromHtml(html, "top");
    expect(chart).toBeNull();
  });

  it("rejects trouser tables when evaluating a top and selects correct category table", () => {
    const html = `
      <html>
        <body>
          <div class="bottoms-guide">
            <h3>Trousers Size Guide</h3>
            <table>
              <tr><th>Size</th><th>Inseam</th><th>Outseam</th></tr>
              <tr><td>30</td><td>76</td><td>100</td></tr>
              <tr><td>32</td><td>81</td><td>104</td></tr>
            </table>
          </div>
          <div class="tops-guide">
            <h3>Tops Size Guide</h3>
            <table>
              <tr><th>Size</th><th>Chest</th><th>Length</th></tr>
              <tr><td>M</td><td>100</td><td>72</td></tr>
              <tr><td>L</td><td>106</td><td>74</td></tr>
            </table>
          </div>
        </body>
      </html>
    `;

    const topChart = TableChartExtractor.extractFromHtml(html, "top");
    expect(topChart).not.toBeNull();
    expect(topChart!.sizes[0].label).toBe("M");
    expect(topChart!.sizes[0].bodyRanges?.chest?.min).toBe(100);

    const trouserChart = TableChartExtractor.extractFromHtml(html, "trousers");
    expect(trouserChart).not.toBeNull();
    expect(trouserChart!.sizes[0].label).toBe("30");
    expect(trouserChart!.sizes[0].bodyRanges?.inseam?.min).toBe(76);
  });

  it("parses dual sizes and decimal waist ranges correctly", () => {
    const html = `
      <html>
        <body>
          <table>
            <tr><th>Size</th><th>Waist (cm)</th><th>Hip (cm)</th></tr>
            <tr><td>S/M</td><td>76.5 - 81.5</td><td>92.5 - 97.5</td></tr>
            <tr><td>L/XL</td><td>86.5 - 91.5</td><td>102.5 - 107.5</td></tr>
          </table>
        </body>
      </html>
    `;

    const chart = TableChartExtractor.extractFromHtml(html, "trousers");
    expect(chart).not.toBeNull();
    expect(chart!.sizes).toHaveLength(2);
    expect(chart!.sizes[0].label).toBe("S/M");
    expect(chart!.sizes[0].bodyRanges?.waist?.min).toBe(76.5);
    expect(chart!.sizes[0].bodyRanges?.waist?.max).toBe(81.5);
  });

  it("discards footwear sizing tables with US/UK/EU shoe sizes", () => {
    const footwearHtml = `
      <html>
        <body>
          <div class="footwear-sizing">
            <h3>Shoe Size Chart</h3>
            <table>
              <tr><th>US</th><th>UK</th><th>EU</th><th>CM</th></tr>
              <tr><td>8</td><td>7.5</td><td>41</td><td>26</td></tr>
              <tr><td>9</td><td>8.5</td><td>42</td><td>27</td></tr>
              <tr><td>10</td><td>9.5</td><td>43</td><td>28</td></tr>
            </table>
          </div>
        </body>
      </html>
    `;

    const chart = TableChartExtractor.extractFromHtml(footwearHtml, "top");
    expect(chart).toBeNull();
  });

  it("handles mixed unit columns by properly scaling each column", () => {
    const mixedHtml = `
      <html>
        <body>
          <table>
            <tr><th>Size</th><th>Chest (cm)</th><th>Waist (in)</th></tr>
            <tr><td>S</td><td>90-94</td><td>30-32</td></tr>
            <tr><td>M</td><td>98-102</td><td>34-36</td></tr>
          </table>
        </body>
      </html>
    `;

    const chart = TableChartExtractor.extractFromHtml(mixedHtml, "top");
    expect(chart).not.toBeNull();
    expect(chart!.sizes[0].label).toBe("S");
    // Chest in cm remains 90-94cm
    expect(chart!.sizes[0].bodyRanges?.chest?.min).toBe(90);
    // Waist in inches (30in) converts to 76.2cm
    expect(chart!.sizes[0].bodyRanges?.waist?.min).toBeCloseTo(76.2, 1);
  });
});
