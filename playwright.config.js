import { defineConfig, devices } from "@playwright/test";
const exe = process.env.CHROMIUM_PATH ? { launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ["--no-sandbox", "--disable-gpu"] } } : {};
export default defineConfig({
  testDir: "tests",
  timeout: 90_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: { baseURL: "http://localhost:4173", ...exe },
  webServer: { command: "python3 -m http.server 4173", port: 4173, reuseExistingServer: true, stdout: "ignore", stderr: "ignore" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], ...exe } },
    { name: "mobile", use: { ...devices["Pixel 7"], ...exe } },
  ],
});
