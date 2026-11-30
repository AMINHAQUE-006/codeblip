import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { lstat, readFile, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import mongoose from "mongoose";
import { chromium, type BrowserContext, type Page } from "playwright-core";
import { connectDatabase, Participant, Room, Session, User, Workspace } from "../src/models.js";
import { ideRoot, ideUrl, production, workspaceRoot } from "../src/config.js";

if (production) throw new Error("Run the development flow test on localhost.");
const origin = process.env.APP_ORIGIN || "http://localhost:3000";
const password = process.env.CODE_SERVER_PASSWORD;
if (!password) throw new Error("Set CODE_SERVER_PASSWORD to the local IDE password for the browser test.");
if (!["localhost", "127.0.0.1"].includes(new URL(origin).hostname)) throw new Error("Local classroom URL required.");

const runId = randomUUID();
const roomName = "Flow test " + runId;
const testEmail = "flow-" + runId + "@example.test";
const demoPassword = randomUUID();
const headers = { "X-CodeBlip-Request": "1" };
const contexts: BrowserContext[] = [];
await connectDatabase();
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || (process.platform === "win32" ? "msedge" : "chrome"),
  headless: true,
});

async function pageForUser() {
  const context = await browser.newContext();
  contexts.push(context);
  return context.newPage();
}
async function login(page: Page, email: string, value: string) {
  await page.goto(origin + "/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(value);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await page.getByRole("heading", { name: "Your classroom." }).waitFor();
}
async function verifyIDE(page: Page, roomId: string, userId: string, role: "owner" | "participant") {
  await page.waitForURL(url => url.origin === ideUrl.origin, { timeout: 45000 });
  const field = page.locator('input[name="password"]');
  if (new URL(page.url()).pathname.endsWith("/login")) {
    await field.fill(password!);
    await field.press("Enter");
  }
  const expected = path.posix.join(ideRoot.replaceAll("\\", "/"), roomId, userId);
  await page.waitForURL(url => url.searchParams.get("folder") === expected);
  await page.locator(".monaco-workbench").waitFor({ timeout: 60000 });
  const trust = page.getByRole("button", { name: /yes, i trust/i });
  if (await trust.isVisible()) await trust.click();
  await page.getByRole("treeitem", { name: /package\.json/i }).first().waitFor({ timeout: 45000 });
  const activity = page.locator('.activitybar [aria-label^="CodeBlip"]').first();
  await activity.waitFor({ timeout: 45000 });
  await activity.click();
  await page.locator(".sidebar").getByText("Participants", { exact: true }).waitFor({ timeout: 45000 });
  await page.locator(".sidebar").getByText("Connected", { exact: true }).waitFor({ timeout: 45000 });
  if (role === "participant") await page.locator(".sidebar").getByText("Leave room", { exact: true }).waitFor();
}
async function logout(page: Page) {
  await page.goto(origin);
  await page.getByLabel("Account menu").click();
  await page.getByRole("button", { name: "Log out" }).click();
  await page.waitForURL(origin + "/login");
  assert.equal((await page.request.get(origin + "/api/auth/me")).status(), 401);
}

try {
  const guest = await pageForUser();
  await guest.goto(origin);
  await guest.waitForURL(origin + "/login");
  await guest.setViewportSize({ width: 390, height: 844 });
  await guest.getByLabel("Switch color theme").click();
  await guest.reload();
  assert.equal(await guest.locator("html").getAttribute("data-theme"), "dark");
  assert.ok(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await guest.getByLabel("Switch color theme").click();
  assert.equal((await guest.request.get(origin + "/api/rooms")).status(), 401);
  await guest.getByRole("link", { name: "Create an account" }).click();
  await guest.getByLabel("Full name").fill("Flow Tester");
  await guest.getByLabel("Email address").fill(testEmail);
  await guest.getByLabel("Password", { exact: true }).fill(demoPassword);
  await guest.getByRole("button", { name: "Create account" }).click();
  await guest.getByRole("heading", { name: "Your classroom." }).waitFor();
  const registered = await User.findOne({ email: testEmail }).select("+passwordHash").orFail();
  assert.notEqual(registered.passwordHash, demoPassword);
  const cookie = (await guest.context().cookies()).find(c => c.name === "codeblip_session");
  assert.ok(cookie?.httpOnly && cookie.expires > Date.now() / 1000);
  await guest.reload();
  await guest.getByRole("heading", { name: "Your classroom." }).waitFor();
  await logout(guest);
  await login(guest, testEmail, demoPassword);
  console.log("PASS  Signup, password hashing, cookie persistence, login, logout and protected routes");

  const owner = await pageForUser();
  const student = await pageForUser();
  await login(owner, "admin@codeblip.com", "Admin@123");
  await login(student, "student@codeblip.com", "Student@123");
  const me = async (page: Page) => (await (await page.request.get(origin + "/api/auth/me")).json()).user;
  const adminUser = await me(owner);
  const studentUser = await me(student);
  assert.equal(adminUser.role, "admin");
  await owner.getByRole("button", { name: "Create room", exact: true }).click();
  const dialog = owner.getByRole("dialog", { name: "Create a room" });
  await dialog.getByLabel("Room name").fill(roomName);
  await dialog.getByRole("radio", { name: "React" }).check();
  const [creationResult] = await Promise.all([
    owner.waitForResponse(r => r.url() === origin + "/api/rooms" && r.request().method() === "POST"),
    dialog.getByRole("button", { name: "Create room", exact: true }).click(),
  ]);
  assert.equal(creationResult.status(), 201);
  const saved = await Room.findOne({ name: roomName, ownerId: adminUser.id }).orFail();
  const room = { id: saved._id.toString(), code: saved.code.match(/.{4}/g)!.join("-") };
  assert.equal(saved.ownerId.toString(), adminUser.id);
  assert.equal(saved.environment, "react");
  const duplicate = await owner.request.post(origin + "/api/rooms", {
    headers, data: { name: roomName, environment: "react", requestId: saved.requestId },
  });
  assert.equal((await duplicate.json()).room.id, room.id);
  await verifyIDE(owner, room.id, adminUser.id, "owner");
  await owner.goto(origin);
  await owner.getByRole("button", { name: "Your rooms and invite codes" }).click();
  await owner.getByText(room.code, { exact: true }).waitFor();
  console.log("PASS  Seeded admin creates a React room, opens its editor and retrieves the invite code");

  assert.equal((await student.request.post(origin + "/api/rooms/" + room.id + "/open", { headers, data: {} })).status(), 403);
  await student.getByLabel("Join with a room code").fill(room.code.toLowerCase());
  await student.getByRole("button", { name: "Join room", exact: true }).click();
  await verifyIDE(student, room.id, studentUser.id, "participant");
  const reopened = await owner.request.post(origin + "/api/rooms/" + room.id + "/open", { headers, data: {} });
  assert.equal(reopened.status(), 200);
  await owner.goto((await reopened.json()).ideUrl);
  await verifyIDE(owner, room.id, adminUser.id, "owner");
  await owner.locator(".sidebar").getByText("Participants", { exact: true }).click();
  const studentTree = owner.getByRole("treeitem", { name: new RegExp(studentUser.name, "i") });
  await studentTree.waitFor();
  await studentTree.locator(".monaco-tl-twistie").click();
  await owner.locator(".sidebar").getByText("index.html", { exact: true }).click();
  await owner.locator(".tabs-container").getByText(/index\.html/).waitFor();
  const ownerFiles = await Workspace.findOne({ roomId: room.id, userId: adminUser.id }).orFail();
  const files = await Workspace.findOne({ roomId: room.id, userId: studentUser.id }).orFail();
  assert.notEqual(files.workspacePath, ownerFiles.workspacePath);
  assert.equal(files.workspacePath, path.join(await realpath(workspaceRoot), room.id, studentUser.id));
  const main = path.join(files.workspacePath, "src/main.jsx");
  assert.match(await readFile(main, "utf8"), /createRoot/);
  await writeFile(main, "// changed by the flow test\n");
  await rm(path.join(files.workspacePath, "index.html"));
  const joins = await Promise.all([1, 2, 3].map(() => student.request.post(origin + "/api/rooms/join", { headers, data: { code: room.code } })));
  assert.ok(joins.every(r => r.ok()), JSON.stringify(await Promise.all(joins.map(async r => ({ status: r.status(), body: await r.text() })))));
  assert.match(await readFile(main, "utf8"), /changed by the flow test/);
  await assert.rejects(lstat(path.join(files.workspacePath, "index.html")), { code: "ENOENT" });
  assert.match(await readFile(path.join(ownerFiles.workspacePath, "src/main.jsx"), "utf8"), /createRoot/);
  assert.equal(await Participant.countDocuments({ roomId: room.id }), 2);
  assert.equal(await Workspace.countDocuments({ roomId: room.id }), 2);
  assert.equal((await student.request.post(origin + "/api/rooms/join", { headers, data: { code: "../bad" } })).status(), 400);
  console.log("PASS  Seeded student joins in the browser, sees starter files in VS Code, and preserves edits on concurrent rejoin");

  for (const [environment, starter] of [["html-css-js", "index.html"], ["nodejs", "index.js"]]) {
    const result = await owner.request.post(origin + "/api/rooms", { headers, data: { name: roomName, environment } });
    assert.equal(result.status(), 201);
    const entry = await result.json();
    const seeded = await Workspace.findOne({ roomId: entry.room.id, userId: adminUser.id }).orFail();
    assert.ok((await readFile(path.join(seeded.workspacePath, starter))).length > 0);
  }
  console.log("PASS  HTML/CSS/JavaScript and Node.js templates initialize");
} finally {
  // Only remove fixtures made under this run's random name and IDs.
  for (const context of contexts) {
    await context.request.post(origin + "/api/auth/logout", { headers, data: {} }).catch(() => {});
  }
  await browser.close();
  const root = await realpath(workspaceRoot);
  for (const room of await Room.find({ name: roomName })) {
    const id = room._id.toString();
    const directory = path.resolve(root, id);
    if (!/^[a-f0-9]{24}$/.test(id) || path.dirname(directory) !== root) throw new Error("Unexpected fixture path");
    await rm(directory, { recursive: true, force: true });
    await Workspace.deleteMany({ roomId: room._id });
    await Participant.deleteMany({ roomId: room._id });
    await Room.deleteOne({ _id: room._id, name: roomName });
  }
  const guest = await User.findOne({ email: testEmail });
  if (guest) {
    await Session.deleteMany({ userId: guest._id });
    await User.deleteOne({ _id: guest._id, email: testEmail });
  }
  await mongoose.disconnect();
}
