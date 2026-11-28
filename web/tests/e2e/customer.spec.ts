import { expect, test } from "@playwright/test";

test.describe("customer support form", () => {
  test("shows clear inline errors for empty and invalid fields", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Изпрати запитването" }).click();
    await expect(page.getByText("Моля, въведете името си.")).toBeVisible();
    await page.getByLabel("Имейл").fill("not-an-email");
    await page.getByLabel("Номер на поръчка").fill("12345");
    await page.getByRole("button", { name: "Изпрати запитването" }).click();
    await expect(page.getByText(/Имейлът не изглежда валиден/)).toBeVisible();
    await expect(page.getByText(/HT-12345/).first()).toBeVisible();
  });

  test("R1: wrong order/e-mail combination gets a specific error", async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("Име", { exact: true }).fill("Петър Георгиев");
    await page.getByLabel("Имейл").fill("someone.else@example.com");
    await page.getByLabel("Номер на поръчка").fill("HT-10428");
    await page.getByLabel("Съобщение").fill("Моля, откажете поръчката ми.");
    await page.getByRole("button", { name: "Изпрати запитването" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Не намираме" })).toContainText("Не намираме поръчка с този номер и имейл");
  });

  test("valid request shows the ticket number", async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("Име", { exact: true }).fill("Мария Петрова");
    await page.getByLabel("Имейл").fill("maria.petrova@example.com");
    await page.getByLabel("Номер на поръчка").fill("HT-10421");
    await page.getByLabel("Съобщение").fill("Вторият контакт не ми трябва, как да го върна?");
    await page.getByRole("button", { name: "Изпрати запитването" }).click();
    await expect(page.getByText(/^TCK-\d{6}$/)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("до 1 работен ден")).toBeVisible();
  });

  test("language toggle switches to English", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "en", exact: true }).click();
    await expect(page.getByRole("heading", { name: "How can we help?" })).toBeVisible();
  });

  test("no n8n URL or secret ever reaches the browser", async ({ page }) => {
    const bodies: string[] = [];
    page.on("response", async (r) => {
      if (r.request().resourceType() === "document" || r.request().resourceType() === "script") bodies.push(await r.text().catch(() => ""));
    });
    await page.goto("/");
    await page.goto("/track");
    const all = bodies.join("\n");
    expect(all).not.toContain("5679");
    expect(all).not.toContain("/webhook/");
    expect(all).not.toContain("ci-webhook-secret");
  });
});
