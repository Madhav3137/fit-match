import { describe, it, expect } from "vitest";
import { POST } from "./route";
import { NextRequest } from "next/server";

describe("Manual Chart API Validation (POST /api/analyze/manual)", () => {
  const createRequest = (body: any) =>
    new NextRequest("http://localhost:3000/api/analyze/manual", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  it("rejects reversed ranges where min exceeds max with 400 status", async () => {
    const reversedPayload = {
      productTitle: "Test Trouser",
      brand: "Acme",
      category: "trousers",
      sizes: [
        {
          label: "32",
          waistMin: 85,
          waistMax: 80, // Reversed!
        },
      ],
    };

    const res = await POST(createRequest(reversedPayload));
    expect(res.status).toBe(400);

    const body = await res.json();
    expect(body.error.code).toBe("INVALID_CHART_DATA");
    expect(JSON.stringify(body.error.details)).toContain("cannot exceed maximum");
  });

  it("rejects incomplete ranges where only min or max is provided with 400 status", async () => {
    const incompletePayload = {
      productTitle: "Test Trouser",
      brand: "Acme",
      category: "trousers",
      sizes: [
        {
          label: "32",
          waistMin: 80, // waistMax missing!
        },
      ],
    };

    const res = await POST(createRequest(incompletePayload));
    expect(res.status).toBe(400);

    const body = await res.json();
    expect(body.error.code).toBe("INVALID_CHART_DATA");
    expect(JSON.stringify(body.error.details)).toContain("both minimum and maximum bounds are required");
  });

  it("rejects size definitions that contain no valid measurement ranges", async () => {
    const emptySizePayload = {
      productTitle: "Test Top",
      brand: "Acme",
      category: "top",
      sizes: [
        {
          label: "M",
        },
      ],
    };

    const res = await POST(createRequest(emptySizePayload));
    expect(res.status).toBe(400);

    const body = await res.json();
    expect(body.error.code).toBe("INVALID_CHART_DATA");
    expect(JSON.stringify(body.error.details)).toContain("must include at least one complete measurement range");
  });

  it("accepts valid sizes with complete ranges including outseam and inseam", async () => {
    const validPayload = {
      productTitle: "Tailored Trousers",
      brand: "COS",
      category: "trousers",
      sizes: [
        {
          label: "48",
          waistMin: 80,
          waistMax: 84,
          hipMin: 96,
          hipMax: 100,
          inseamMin: 80,
          inseamMax: 83,
          outseamMin: 104,
          outseamMax: 107,
        },
      ],
      profileData: {
        heightCm: 178,
        waistCm: 82,
        hipCm: 98,
        outseamCm: 105,
        fitPreference: "regular",
      },
    };

    const res = await POST(createRequest(validPayload));
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.recommendation).toBeDefined();
    expect(body.recommendation.recommendedSize).toBe("48");
  });

  it("accepts garment_measures chartType and evaluates using ease models", async () => {
    const garmentPayload = {
      productTitle: "Relaxed Fit Tee",
      brand: "Acme",
      category: "top",
      chartType: "garment_measures",
      sizes: [
        { label: "S", chest: 100, waist: 90 },
        { label: "M", chest: 108, waist: 96 },
        { label: "L", chest: 116, waist: 102 },
      ],
      profileData: {
        heightCm: 180,
        chestCm: 100, // 100cm body matches 108cm (+8cm ease)
        waistCm: 88,
        fitPreference: "regular",
      },
    };

    const res = await POST(createRequest(garmentPayload));
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.chart.chart.type).toBe("garment_measures");
    expect(body.recommendation.recommendedSize).toBe("M");
    expect(body.recommendation.reasons.some((r: string) => r.includes("ease allowances"))).toBe(true);
  });

  it("converts inches to centimeters when unit is 'in'", async () => {
    const inchPayload = {
      productTitle: "Oxford Shirt",
      brand: "Gitman",
      category: "top",
      chartType: "body_ranges",
      unit: "in",
      sizes: [
        {
          label: "M",
          chestMin: 38, // 38in = 96.5cm
          chestMax: 40, // 40in = 101.6cm
          waistMin: 32, // 32in = 81.3cm
          waistMax: 34, // 34in = 86.4cm
        },
      ],
      profileData: {
        heightCm: 180,
        chestCm: 99,
        waistCm: 83,
        fitPreference: "regular",
      },
    };

    const res = await POST(createRequest(inchPayload));
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.chart.chart.unit).toBe("cm");
    const mSize = body.chart.chart.sizes[0];
    expect(mSize.bodyRanges.chest.min).toBe(96.5);
    expect(mSize.bodyRanges.chest.max).toBe(101.6);
    expect(body.recommendation.recommendedSize).toBe("M");
  });

  it("rejects garment_measures with non-positive values", async () => {
    const invalidGarmentPayload = {
      productTitle: "Shirt",
      brand: "Acme",
      category: "top",
      chartType: "garment_measures",
      sizes: [
        { label: "M", chest: -5 },
      ],
    };

    const res = await POST(createRequest(invalidGarmentPayload));
    expect(res.status).toBe(400);

    const body = await res.json();
    expect(body.error.code).toBe("INVALID_CHART_DATA");
  });

  it("rejects conflicting fields when garment fields are passed to body_ranges", async () => {
    const conflictingPayload = {
      productTitle: "Shirt",
      brand: "Acme",
      category: "top",
      chartType: "body_ranges",
      sizes: [
        {
          label: "M",
          chestMin: 95,
          chestMax: 101,
          chest: 104, // Conflicting garment field!
        },
      ],
    };

    const res = await POST(createRequest(conflictingPayload));
    expect(res.status).toBe(400);

    const body = await res.json();
    expect(body.error.code).toBe("INVALID_CHART_DATA");
    expect(JSON.stringify(body.error.details)).toContain("Conflicting field 'chest' detected in body_ranges mode");
  });

  it("rejects conflicting fields when range bounds are passed to garment_measures", async () => {
    const conflictingPayload = {
      productTitle: "Shirt",
      brand: "Acme",
      category: "top",
      chartType: "garment_measures",
      sizes: [
        {
          label: "M",
          chest: 104,
          chestMin: 95, // Conflicting body range bound!
        },
      ],
    };

    const res = await POST(createRequest(conflictingPayload));
    expect(res.status).toBe(400);

    const body = await res.json();
    expect(body.error.code).toBe("INVALID_CHART_DATA");
    expect(JSON.stringify(body.error.details)).toContain("Conflicting field 'chestMin' detected in garment_measures mode");
  });

  it("ensures manual provenance is strictly marked unverified without verifiedAt timestamp", async () => {
    const validManualPayload = {
      productTitle: "Chino",
      brand: "Incotex",
      category: "trousers",
      chartType: "body_ranges",
      sizes: [
        { label: "32", waistMin: 80, waistMax: 84 },
      ],
    };

    const res = await POST(createRequest(validManualPayload));
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.chart.status).toBe("unverified");
    expect(body.chart.sourceType).toBe("manual");
    expect(body.chart.verifiedAt).toBeUndefined();
    expect(body.chart.chart.provenance.sourceType).toBe("manual");
    expect(body.chart.chart.provenance.isEstimate).toBe(true);
    expect(body.chart.chart.provenance.verifiedAt).toBeUndefined();
  });

  it("propagates explicit measurement semantics through normalization audit trail", async () => {
    const semanticsPayload = {
      productTitle: "Overshirt",
      brand: "Drake's",
      category: "top",
      chartType: "garment_measures",
      sizes: [
        {
          label: "M",
          chest: 54, // Flat width pit-to-pit
          waist: 96, // Full circumference
          semantics: {
            chest: "flat_width",
            waist: "circumference",
          },
        },
      ],
      profileData: {
        heightCm: 180,
        chestCm: 100,
        waistCm: 88,
        fitPreference: "regular",
      },
    };

    const res = await POST(createRequest(semanticsPayload));
    expect(res.status).toBe(200);

    const body = await res.json();
    const sizeM = body.chart.chart.sizes[0];
    // Flat width chest (54cm) must be doubled to 108cm
    expect(sizeM.garmentMeasures.chest).toBe(108);
    expect(sizeM.garmentMeasureSemantics.chest).toBe("flat_width");
    // Circumference waist (96cm) must NOT be doubled
    expect(sizeM.garmentMeasures.waist).toBe(96);
    expect(sizeM.garmentMeasureSemantics.waist).toBe("circumference");
  });

  it("rejects physically implausible dimensions at the API layer with 400", async () => {
    const implausiblePayload = {
      productTitle: "T-Shirt",
      brand: "Acme",
      category: "top",
      chartType: "body_ranges",
      sizes: [
        {
          label: "XXL",
          chestMin: 450, // Implausible human chest > 200cm
          chestMax: 470,
        },
      ],
    };

    const res = await POST(createRequest(implausiblePayload));
    expect(res.status).toBe(400);

    const body = await res.json();
    expect(body.error.code).toBe("INVALID_CHART_DATA");
    expect(JSON.stringify(body.error.details)).toContain("physically implausible");
  });

  it("rejects multi-row charts if any single row contains invalid bounds", async () => {
    const multiRowPayload = {
      productTitle: "Trouser",
      brand: "Acme",
      category: "trousers",
      chartType: "body_ranges",
      sizes: [
        { label: "30", waistMin: 76, waistMax: 80 },
        { label: "32", waistMin: 85, waistMax: 81 }, // Reversed bounds!
      ],
    };

    const res = await POST(createRequest(multiRowPayload));
    expect(res.status).toBe(400);

    const body = await res.json();
    expect(body.error.code).toBe("INVALID_CHART_DATA");
    expect(JSON.stringify(body.error.details)).toContain("cannot exceed maximum");
  });

  it("rejects oversized request payloads exceeding 100KB with 413 status", async () => {
    const largePayload = {
      productTitle: "Trouser",
      brand: "Acme",
      category: "trousers",
      chartType: "body_ranges",
      sizes: [{ label: "30", waistMin: 76, waistMax: 80 }],
    };

    const req = new NextRequest("http://localhost:3000/api/analyze/manual", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": "105000",
      },
      body: JSON.stringify(largePayload),
    });

    const res = await POST(req);
    expect(res.status).toBe(413);
    const body = await res.json();
    expect(body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("preserves product URL if provided in manual analysis submission", async () => {
    const payloadWithUrl = {
      productTitle: "Custom Trouser",
      brand: "Acme",
      category: "trousers",
      chartType: "body_ranges",
      url: "https://atelier-studio.com/custom-trouser",
      sizes: [{ label: "32", waistMin: 80, waistMax: 84 }],
    };

    const res = await POST(createRequest(payloadWithUrl));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.url).toBe("https://atelier-studio.com/custom-trouser");
    expect(body.canonicalUrl).toBe("https://atelier-studio.com/custom-trouser");
  });
});

