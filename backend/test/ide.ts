import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { realpath, rm } from "node:fs/promises";
import path from "node:path";
import mongoose from "mongoose";
import { io, type Socket } from "socket.io-client";
import { connectDatabase, Announcement, IdeSession, Participant, Room, Workspace } from "../src/models.js";
import { workspaceRoot } from "../src/config.js";

const origin = process.env.API_URL || "http://127.0.0.1:5000";
const base = origin + "/api";
const name = `IDE test ${randomUUID()}`;
let roomId = "";
const cookies: string[] = [];
const sockets: Socket[] = [];

function event<T>(socket: Socket, name: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`Timed out waiting for ${name}`)), 5000);
    socket.once(name, value => { clearTimeout(timeout); resolve(value as T); });
  });
}
async function connect(cookie: string) {
  const socket = io(origin, { path: "/api/ide/socket.io", transports: ["websocket"], auth: { roomId }, extraHeaders:{Cookie:cookie}, reconnection: false });
  sockets.push(socket);
  await event(socket, "connect");
  return socket;
}

async function login(email: string, password: string) {
  const response = await fetch(base + "/auth/login", { method: "POST", headers: { "Content-Type": "application/json", "X-CodeBlip-Request": "1" }, body: JSON.stringify({ email, password }) });
  assert.equal(response.status, 200, await response.text().catch(() => ""));
  const cookie = response.headers.get("set-cookie")?.match(/codeblip_session=[a-f0-9]{64}/)?.[0];
  assert.ok(cookie);
  cookies.push(cookie);
  return cookie;
}
async function room(cookie: string, endpoint: string, body: unknown) {
  return fetch(base + endpoint, { method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json", "X-CodeBlip-Request": "1" }, body: JSON.stringify(body) });
}
async function ide(cookie:string, endpoint:string, method="GET", body?:unknown) {
  return fetch(base + "/rooms/" + roomId + "/ide" + endpoint, {
    method,headers:{Cookie:cookie,"Content-Type":"application/json","X-CodeBlip-Request":"1"},
    body:body===undefined?undefined:JSON.stringify(body)
  });
}
await connectDatabase();
try {
  const ownerCookie = await login("admin@codeblip.com", "Admin@123");
  const studentCookie = await login("student@codeblip.com", "Student@123");
  const created = await room(ownerCookie, "/rooms", { name, environment: "html-css-js" });
  assert.equal(created.status, 201);
  const entry = await created.json();
  roomId = entry.room.id;
  const joined = await room(studentCookie, "/rooms/join", { code: entry.room.code });
  assert.equal(joined.status, 200);
  const rejoins = await Promise.all(Array.from({ length: 10 }, () => room(studentCookie, "/rooms/join", { code: entry.room.code })));
  assert.ok(rejoins.every(result => result.ok), JSON.stringify(await Promise.all(rejoins.map(async result => ({ status: result.status, body: await result.text() })))));
  const owner = (await Workspace.findOne({ roomId, userId: (await (await fetch(base + "/auth/me", { headers: { Cookie: ownerCookie } })).json()).user.id }).orFail()).userId.toString();
  const student = (await Workspace.findOne({ roomId, userId: (await (await fetch(base + "/auth/me", { headers: { Cookie: studentCookie } })).json()).user.id }).orFail()).userId.toString();

  const context = await (await ide(ownerCookie, "/context")).json();
  assert.equal(context.role, "owner");
  assert.equal(context.participants.length, 2);
  assert.equal((await (await ide(studentCookie, "/context")).json()).role, "participant");
  const ownerSocket = await connect(ownerCookie);
  const studentSocket = await connect(studentCookie);
  const presence = await (await ide(ownerCookie, "/context")).json();
  assert.ok(presence.participants.every((person: { online: boolean }) => person.online));
  assert.equal((await ide(studentCookie, `/tree?userId=${owner}`)).status, 403);
  assert.equal((await ide(studentCookie, "/announcements", "POST", { text: "Forbidden" })).status, 403);
  assert.equal((await ide(studentCookie, "/push", "POST", { userIds: [owner], path: "x.txt", content: "x" })).status, 403);
  const announcementEvent = event<{ text: string }>(studentSocket, "announcement");
  const announced = await ide(ownerCookie, "/announcements", "POST", { text: "Welcome to class" });
  assert.equal(announced.status, 201);
  assert.equal((await announcementEvent).text, "Welcome to class");
  assert.equal((await (await ide(studentCookie, "/announcements")).json()).announcements[0].text, "Welcome to class");
  const file = "exercise.txt";
  const changed = event<{ userId: string; path: string }>(ownerSocket, "workspaceChanged");
  assert.equal((await ide(ownerCookie, "/file", "POST", { userId: student, path: file, content: "one" })).status, 201);
  assert.deepEqual({ userId: (await changed).userId, path: file }, { userId: student, path: file });
  const first = await (await ide(ownerCookie, `/file?userId=${student}&path=${file}`)).json();
  assert.equal(first.content, "one");
  assert.equal((await ide(ownerCookie, "/file", "PUT", { userId: student, path: file, content: "two", version: first.version })).status, 200);
  assert.equal((await ide(ownerCookie, "/file", "PUT", { userId: student, path: file, content: "lost", version: first.version })).status, 409);
  assert.equal((await (await ide(ownerCookie, `/file?userId=${student}&path=${file}`)).json()).content, "two");
  assert.equal((await ide(ownerCookie, "/push", "POST", { userIds: [student], path: file, content: "overwrite" })).status, 200);
  assert.equal((await (await ide(ownerCookie, `/file?userId=${student}&path=${file}`)).json()).content, "two");
  assert.equal((await ide(ownerCookie, `/tree?userId=${student}&path=../`, "GET")).status, 400);
  const folder = {userId:student,path:"lesson"};
  assert.equal((await ide(studentCookie,"/folder","POST",folder)).status,201);
  assert.equal((await ide(studentCookie,"/rename","POST",{...folder,newPath:"lesson2"})).status,204);
  assert.equal((await ide(studentCookie,"/folder","DELETE",{...folder,path:"lesson2"})).status,204);
  const record=await (await ide(studentCookie,"/file?userId="+student+"&path="+file)).json();
  const simultaneous=await Promise.all(["A","B"].map(content=>ide(studentCookie,"/file","PUT",{userId:student,path:file,content,version:record.version})));
  assert.deepEqual(simultaneous.map(r=>r.status).sort(),[200,409]);
  for(const path of [".codeblip/session.json",".ENV.local","dir/../file","x:stream",".git/config","CON"]) {
    assert.equal((await ide(studentCookie,"/file","POST",{userId:student,path,content:"x"})).status,400);
  }
  const csrf=await fetch(base+"/rooms/"+roomId+"/ide/file",{method:"POST",headers:{Cookie:studentCookie,"Content-Type":"application/json"},body:"{}"});
  assert.equal(csrf.status,403);
  const second=await connect(studentCookie);second.disconnect();
  assert.ok((await (await ide(ownerCookie,"/context")).json()).participants.find((p:{id:string})=>p.id===student).online);
  const allowed=await ide(ownerCookie,"/project?userId="+student);
  assert.equal(allowed.status,200);
  assert.ok(!Object.keys((await allowed.json()).files).some(f=>f.startsWith(".codeblip")));
  const disconnected = event(studentSocket, "disconnect");
  assert.equal((await ide(studentCookie, "/leave", "POST", {})).status, 204);
  await disconnected;
  assert.equal((await ide(studentCookie, "/context")).status, 403);
  console.log("PASS IDE sessions, roles, Socket.IO presence and events, files, version conflicts, starter push, and leave");
} finally {
  for (const socket of sockets) socket.disconnect();
  for (const cookie of cookies) await room(cookie, "/auth/logout", {}).catch(() => {});
  if (roomId) {
    const root = await realpath(workspaceRoot);
    const folder = path.resolve(root, roomId);
    if (path.dirname(folder) !== root) throw new Error("Unsafe test cleanup path.");
    await rm(folder, { recursive: true, force: true });
    await Promise.all([Announcement.deleteMany({ roomId }), IdeSession.deleteMany({ roomId }), Workspace.deleteMany({ roomId }), Participant.deleteMany({ roomId }), Room.deleteOne({ _id: roomId, name })]);
  }
  await mongoose.disconnect();
}
