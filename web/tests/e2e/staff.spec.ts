import { expect, test } from "@playwright/test";

test.describe("staff area", () => {
  test("dashboard redirects anonymous users to login", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });

  test("staff APIs refuse anonymous requests", async ({ request }) => {
    expect((await request.get("/api/staff/tickets")).status()).toBe(401);
    expect((await request.get("/api/stream")).status()).toBe(401);
    expect((await request.post("/api/staff/assistant", { data: { message: "hi" } })).status()).toBe(401);
  });

  test("track lookup never reveals another customer's ticket", async ({ request }) => {
    const r = await request.post("/api/track", { data: { ticketNo: "TCK-000001", email: "nobody@example.com" } });
    expect(r.status()).toBe(404);
  });

  test("wrong password shows a helpful error", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill("agent@hometech.example");
    await page.getByLabel("Password", { exact: true }).fill("definitely-wrong-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("don't match a staff account")).toBeVisible();
  });

  test("seeded agent can sign in and sees the live board", async ({ page }) => {
    test.skip(!process.env.SEED_AGENT_PASSWORD, "SEED_AGENT_PASSWORD not set");
    await page.goto("/login");
    await page.getByLabel("Email").fill(process.env.SEED_AGENT_EMAIL ?? "agent@hometech.example");
    await page.getByLabel("Password", { exact: true }).fill(process.env.SEED_AGENT_PASSWORD!);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole("heading", { name: "Tickets" })).toBeVisible();
    await expect(page.getByText("Live", { exact: true })).toBeVisible({ timeout: 10_000 });
    // agents don't get the manager assistant
    await expect(page.getByRole("link", { name: "Assistant" })).toHaveCount(0);
  });
});
