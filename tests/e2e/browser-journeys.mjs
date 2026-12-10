import fs from "fs";
import path from "path";
import { createRequire } from "module";

import os from "os";

const require = createRequire(import.meta.url);
const playwrightPath = process.env.PLAYWRIGHT_MODULE || (() => {
  try {
    return require.resolve("playwright");
  } catch {
    return path.join(os.homedir(), ".npm/_npx/e41f203b7505f1fb/node_modules/playwright");
  }
})();
const { chromium } = require(playwrightPath);

const EXECUTABLE_PATH =
  process.env.CHROMIUM_EXECUTABLE_PATH ||
  [
    path.join(os.homedir(), "Library/Caches/ms-playwright/chromium-1228/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"),
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].find((p) => fs.existsSync(p));

const BASE_URL = process.env.E2E_BASE_URL || "http://127.0.0.1:3000";
const OUT_DIR =
  process.argv[2] ||
  path.resolve(process.cwd(), ".e2e-artifacts");
fs.mkdirSync(OUT_DIR, { recursive: true });

const VIEWPORTS = [
  { name: "360", width: 360, height: 800 },
  { name: "390", width: 390, height: 844 },
  { name: "768", width: 768, height: 1024 },
  { name: "1024", width: 1024, height: 768 },
  { name: "1440", width: 1440, height: 900 },
];

async function dismissIntroIfPresent(page) {
  const skipCue = page.locator("text=CLICK OR TAP TO SKIP");
  if (await skipCue.isVisible().catch(() => false)) {
    await skipCue.click({ force: true }).catch(() => {});
    await page.waitForTimeout(800);
  }
}

async function run() {
  const browser = await chromium.launch({
    executablePath: EXECUTABLE_PATH,
    headless: true,
    args: ["--enable-webgl", "--use-gl=angle", "--use-angle=swiftshader", "--no-sandbox"],
  });

  const results = {
    baseUrl: BASE_URL,
    consoleErrors: [],
    pageErrors: [],
    failedRequests: [],
    unexpectedHttpErrors: [],
    viewports: {},
    journeys: {},
  };

  try {
    // ------------------------------------------------------------------
    // 1. Multi-Viewport Layout, Hydration, WebGL & Nav Overlap Checks
    // ------------------------------------------------------------------
    for (const vp of VIEWPORTS) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();

      page.on("console", (msg) => {
        if (msg.type() === "error") {
          results.consoleErrors.push({ viewport: vp.name, url: page.url(), text: msg.text() });
        }
      });
      page.on("pageerror", (err) => {
        results.pageErrors.push({ viewport: vp.name, url: page.url(), message: err.message });
      });

      const vpStats = {};
      for (const route of ["/", "/profile", "/analyze", "/dashboard"]) {
        await page.goto(`${BASE_URL}${route}`, { waitUntil: "domcontentloaded", timeout: 30000 });
        await page.waitForTimeout(route === "/" ? 2200 : 1200);
        if (route === "/") await dismissIntroIfPresent(page);

        const metrics = await page.evaluate(() => {
          const scrollWidth = document.documentElement.scrollWidth;
          const innerWidth = window.innerWidth;
          const brokenImages = Array.from(document.querySelectorAll("img"))
            .filter((img) => !img.complete || img.naturalWidth === 0)
            .map((img) => img.src);

          const header = document.querySelector("header");
          const navItems = Array.from(document.querySelectorAll("header nav a"));
          let navWrappedOrClipped = false;
          for (const item of navItems) {
            const rect = item.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 28) navWrappedOrClipped = true;
          }

          const canvases = Array.from(document.querySelectorAll("canvas")).map((c) => ({
            width: c.clientWidth,
            height: c.clientHeight,
          }));

          return {
            overflowPx: scrollWidth - innerWidth,
            brokenImages,
            headerHeight: header ? Math.round(header.getBoundingClientRect().height) : 0,
            navWrappedOrClipped,
            canvases,
          };
        });

        vpStats[route] = metrics;

        if (vp.name === "768" && route === "/") {
          await page.screenshot({ path: path.join(OUT_DIR, `after-768-home.png`) });
        }
        if (vp.name === "360" && route === "/") {
          await page.screenshot({ path: path.join(OUT_DIR, `after-360-home.png`) });
        }
        if (vp.name === "1440" && route === "/profile") {
          await page.screenshot({ path: path.join(OUT_DIR, `after-1440-profile.png`) });
        }
      }

      results.viewports[vp.name] = vpStats;
      await ctx.close();
    }

    // ------------------------------------------------------------------
    // 2. End-to-End Guest & Authenticated Journeys (1440px Desktop)
    // ------------------------------------------------------------------
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        // Record all console errors except expected intentional 403 SSRF test resource errors if browser logs fetch errors
        results.consoleErrors.push({ journey: "desktop", url: page.url(), text: msg.text() });
      }
    });
    page.on("pageerror", (err) => {
      results.pageErrors.push({ journey: "desktop", url: page.url(), message: err.message });
    });
    page.on("requestfailed", (req) => {
      results.failedRequests.push({ url: req.url(), reason: req.failure()?.errorText });
    });
    page.on("response", (res) => {
      // Allow intentional SSRF 403 block on /api/analyze during the SSRF UI check
      const isExpectedSsrf = res.url().includes("/api/analyze") && res.status() === 403;
      if (res.status() >= 400 && !isExpectedSsrf) {
        results.unexpectedHttpErrors.push({ url: res.url(), status: res.status() });
      }
    });

    // Journey A: Homepage inspection
    await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    await dismissIntroIfPresent(page);
    await page.waitForTimeout(2800); // allow hero AnimatedCounters to settle (100%, 7)
    await page.screenshot({ path: path.join(OUT_DIR, "after-home-hero.png") });
    const heroText = await page.locator("body").innerText();
    results.journeys.homeHasHonestRetailers =
      heroText.includes("SHOPIFY BOUTIQUES") &&
      !heroText.includes("P > 0.95 CONFIRMED") &&
      !heroText.includes("98% CONFIDENCE");

    // Journey B: Profile Creation, Unit Toggle (cm -> in -> cm), Edit & Delete
    await page.goto(`${BASE_URL}/profile`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1000);
    await page.fill("#chest", "102");
    await page.fill("#waist", "86");
    await page.fill("#height", "180");

    // Toggle to inches and verify conversion works, then back to cm
    await page.click('button:has-text("Inches (in)")');
    await page.waitForTimeout(300);
    const chestInInches = await page.inputValue("#chest");
    await page.click('button:has-text("Centimeters (cm)")');
    await page.waitForTimeout(300);

    await page.click('button[type="submit"]');
    await page.waitForTimeout(600);
    const savedProfileBanner = await page.locator("text=SAVED LOCALLY (GUEST MODE)").isVisible().catch(() => false);
    results.journeys.profileGuestSaveAndConvert = {
      chestInInches,
      savedLocallyBanner: savedProfileBanner,
    };

    // Journey C: SSRF UI rejection on /analyze
    await page.goto(`${BASE_URL}/analyze`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(800);
    await page.fill("#product-url", "http://localhost/admin");
    await page.click('button[type="submit"]');
    await page.waitForTimeout(1000);
    const ssrfAlert = await page.locator("text=Only HTTPS URLs are permitted").isVisible().catch(() => false);
    results.journeys.analyzeSsrfRejectedInUi = ssrfAlert;

    // Journey D: Zara Fallback -> Manual Chart Drawer -> Result -> Persistence Across Reload
    await page.fill("#product-url", "https://www.zara.com/us/en/boxy-tee-p0123.html");
    await page.click('button[type="submit"]');
    await page.waitForTimeout(3500);
    await page.click('button:has-text("Configure Chart")');
    await page.waitForTimeout(500);

    // Check confirmation checkbox and click Apply Size Chart (must NOT be intercepted by footer!)
    await page.locator('[role="dialog"] input[type="checkbox"]').check();
    await page.screenshot({ path: path.join(OUT_DIR, "after-manual-drawer.png") });
    await page.click('button:has-text("Apply Size Chart")');
    await page.waitForSelector('button:has-text("Calculate Fit")', { timeout: 15000 });
    await page.click('button:has-text("Calculate Fit")');
    await page.waitForURL("**/result/**", { timeout: 15000 });
    await page.waitForTimeout(1200);

    const resultUrl = page.url();
    const resultTextBeforeReload = await page.locator("body").innerText();
    await page.screenshot({ path: path.join(OUT_DIR, "after-result-guest.png"), fullPage: true });

    // Hard reload /result/[analysisId] to prove DB persistence across isolated requests
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("text=RECOMMENDED SIZE", { timeout: 15000 });
    const resultTextAfterReload = await page.locator("body").innerText();

    results.journeys.zaraManualToResult = {
      resultUrl,
      persistedAcrossReload:
        resultTextBeforeReload.toUpperCase().includes("CHART SOURCE") &&
        resultTextAfterReload.toUpperCase().includes("CHART SOURCE") &&
        resultTextAfterReload.includes("RECOMMENDED SIZE") &&
        !resultTextAfterReload.includes("Analysis Record Not Found"),
    };

    // Journey E: Account Registration -> Authenticated Profile DB Save -> Save Analysis -> Dashboard Reload
    const testEmail = `e2e_${Date.now()}@fitmatch-audit.test`;
    await page.click('header button:has-text("Sign In")');
    await page.waitForTimeout(300);
    await page.click('button:has-text("Register")');
    await page.fill('input[placeholder="Alexander McQueen"]', "E2E Auditor");
    await page.fill('input[type="email"]', testEmail);
    await page.fill('input[type="password"]', "AuditPass123!");
    await page.click('button:has-text("Create Account")');
    await page.waitForTimeout(1800);

    // Save result to Dashboard via "Save to Hub" button
    const saveBtn = page.locator('button:has-text("Save to Hub")');
    let savedAnalysisClicked = false;
    if (await saveBtn.isVisible().catch(() => false)) {
      await saveBtn.click();
      await page.waitForTimeout(1200);
      savedAnalysisClicked = await page.locator('button:has-text("Saved to Hub")').isVisible().catch(() => false);
    }

    // Visit /profile and save to PostgreSQL account
    await page.goto(`${BASE_URL}/profile`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1000);
    await page.fill("#chest", "100");
    await page.fill("#waist", "84");
    await page.fill("#height", "178");
    await page.click('button[type="submit"]');
    await page.waitForTimeout(1000);
    const savedToAccountBanner = await page.locator("text=SAVED TO ACCOUNT").isVisible().catch(() => false);

    // Visit /dashboard and verify persisted history
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(OUT_DIR, "after-dashboard-auth.png"), fullPage: true });
    const dashText = await page.locator("body").innerText();

    results.journeys.authenticatedSaveAndDashboard = {
      savedAnalysisClicked,
      savedToAccountBanner,
      showsProfileHeight178: dashText.includes("178"),
      showsSavedHistory:
        dashText.includes("Garment Item") ||
        dashText.includes("ZARA") ||
        dashText.includes("Saved Analyses"),
    };

    // Delete profile via modal on /profile to confirm modal z-index & API delete
    await page.goto(`${BASE_URL}/profile`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1000);
    const deleteTrigger = page.locator('button:has-text("DELETE")').first();
    await deleteTrigger.click();
    await page.waitForTimeout(300);
    await page.click('button:has-text("Confirm Delete")');
    await page.waitForTimeout(1200);
    const clearedChest = await page.inputValue("#chest");
    const activeBadgeStillVisible = await page.locator("text=ACTIVE PROFILE STORED").isVisible().catch(() => false);
    results.journeys.profileDeleteModalWorked = clearedChest === "" && !activeBadgeStillVisible;

    await context.close();
  } finally {
    await browser.close();
  }

  console.log(JSON.stringify(results, null, 2));
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
