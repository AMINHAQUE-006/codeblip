# CodeBlip

CodeBlip is a local coding classroom. Sign in, create or join a room, and CodeBlip opens your personal workspace in the upstream VS Code browser workbench. Each room chooses one starter environment.

## Local services

| Component | Address | Purpose |
| --- | --- | --- |
| Next.js App Router | `http://localhost:3000` | Classroom and same-origin API proxy |
| Express | `http://127.0.0.1:5000` | Authentication, rooms and workspaces |
| MongoDB Community | `mongodb://127.0.0.1:27017/codeblip` | Users, sessions, rooms, memberships and workspace records |
| code-server | `http://127.0.0.1:8080` | Password-protected VS Code editor, explorer and terminal |

Run the npm commands below from the **repository root**, the directory containing the npm workspace lockfile. Use Node.js 22.12 or later and npm. The frontend and backend packages live in `codeblip/frontend` and `codeblip/backend`.

## 1. Start MongoDB

Install MongoDB Community Edition for your operating system. On Windows, select the installer option to run MongoDB as a service. [MongoDB Community installation](https://www.mongodb.com/docs/manual/administration/install-community/) · [Windows installation](https://www.mongodb.com/docs/manual/tutorial/install-mongodb-on-windows/)

For a Windows service installation, check its state in PowerShell. Run the second command from an administrator shell if the service is stopped.

```powershell
Get-Service MongoDB
Start-Service MongoDB
```

For a Linux installation with the packaged systemd unit, run `sudo systemctl start mongod`. Keep MongoDB bound to loopback. Verify the connection with MongoDB Shell, if installed.

```sh
mongosh "mongodb://127.0.0.1:27017/codeblip" --eval "db.runCommand({ ping: 1 })"
```

## 2. Install and start code-server

**Linux, macOS or inside WSL.** Install the official standalone release as the ordinary OS user that will run the IDE. Run the server in a separate terminal. [Upstream installation guide](https://coder.com/docs/code-server/install)

```sh
curl -fsSL https://code-server.dev/install.sh -o /tmp/code-server-install.sh
sh /tmp/code-server-install.sh --method=standalone
~/.local/bin/code-server --bind-addr 127.0.0.1:8080 --auth password --disable-telemetry
```

On first launch, code-server generates its own password and config. Read the password locally from `~/.config/code-server/config.yaml` as the IDE user. Keep `auth: password` and the loopback binding. The browser remembers its IDE login separately from the CodeBlip session. [Upstream authentication defaults](https://coder.com/docs/code-server/guide)

**Windows setup in this checkout.** The local IDE runs as user `classroom` inside the Debian WSL distribution `CodeBlip`. Express and MongoDB run on Windows. Restart the installed IDE from PowerShell with the following command.

```powershell
wsl -d CodeBlip -u classroom -- /home/classroom/.local/bin/code-server --bind-addr 127.0.0.1:8080 --auth password --disable-telemetry --disable-update-check
```

To retrieve the IDE password when prompted, run this in your own terminal.

```powershell
wsl -d CodeBlip -u classroom -- sed -n 's/^password: //p' /home/classroom/.config/code-server/config.yaml
```

For a **new Windows machine**, use an existing Debian or Ubuntu WSL distribution, or install Debian with `wsl --install -d Debian` and complete its user setup. In that distribution, install `curl` and CA certificates (`sudo apt update && sudo apt install curl ca-certificates`), then use the Linux commands above. Substitute your distribution and Linux user for the names in the Windows examples.

## 3. Configure CodeBlip

```powershell
npm ci
Copy-Item codeblip/backend/.env.example codeblip/backend/.env
Copy-Item codeblip/frontend/.env.example codeblip/frontend/.env.local
```

Copy example files once on a fresh checkout. Existing local configuration contains machine-specific paths. In a POSIX shell, use `cp` in place of `Copy-Item`. The default settings work when the API and IDE share a filesystem namespace.

| Variable | Package | Default or purpose |
| --- | --- | --- |
| `MONGODB_URI` | backend | `mongodb://127.0.0.1:27017/codeblip` |
| `PORT` | backend | `5000` |
| `IDE_BIND_ADDRESS` | backend | Optional secondary listener on the Windows WSL virtual interface when WSL cannot reach Windows loopback |
| `APP_ORIGIN` | backend | `http://localhost:3000` |
| `WORKSPACE_ROOT` | backend | `workspaces`, relative to `codeblip/` |
| `IDE_URL` | backend | `http://127.0.0.1:8080` |
| `IDE_WORKSPACE_ROOT` | backend | Absolute path of the same workspace root as seen by code-server |
| `IDE_API_URL` | backend | Express address reachable from the code-server extension host; defaults to `http://127.0.0.1:5000` |
| `API_URL` | frontend | `http://127.0.0.1:5000`, used by Next.js on the server |

When Express runs on Windows and the IDE runs in WSL, get the Linux path from the repository root and set `IDE_WORKSPACE_ROOT` to the result in `codeblip/backend/.env`.

```powershell
wsl -d CodeBlip -- wslpath -a codeblip/workspaces
```

For this checkout that value is `/mnt/c/Users/Dell/Documents/codes/Codino/codeblip/workspaces`. The IDE user needs read/write access to the mounted folder. Restart the API after changing its environment. Frontend API proxy changes require restarting development mode or rebuilding the production bundle.

The extension host must be able to reach Express at `IDE_API_URL`. With WSL mirrored networking, the loopback default works. With WSL NAT, find the default gateway using `wsl -d CodeBlip -- ip route`; set `IDE_BIND_ADDRESS` to that Windows WSL virtual interface address and `IDE_API_URL` to `http://<gateway>:5000`. Express keeps its original loopback listener for Next.js and adds the WSL-only listener. Do not bind it to a public interface. Reopen the room after changing these values so its IDE session file is refreshed.

## Install the CodeBlip IDE extension

The CodeBlip extension is built from `codeblip/extension` and installed into the existing upstream code-server. Run this once before opening a classroom workspace, and rerun it after extension updates. It creates `codeblip/extension/codeblip-classroom.vsix` and installs or updates it with `--force`.

From the repository root on this Windows/WSL checkout:

```powershell
.\codeblip\scripts\install-extension.ps1
```

For a different WSL distribution or IDE user, pass `-Distribution` and `-LinuxUser`. On Linux or macOS:

```sh
sh codeblip/scripts/install-extension.sh
```

For a manual build or VSIX transfer, use `cd codeblip/extension`, `npm ci`, then `npm run package:vsix`. Restart or reload open IDE windows after an update. The extension activates when code-server opens. Its contribution sets **Dark Modern** as the default theme for a new profile; user theme selections still take precedence. The editor, explorer, terminal and other native VS Code features stay available.

## 4. Seed and run

```sh
npm run seed
npm run dev
```

Open [CodeBlip](http://localhost:3000). The development launcher starts Next.js and Express together on loopback. MongoDB and code-server run independently.

| Development account | Email | Password |
| --- | --- | --- |
| Admin | `admin@codeblip.com` | `Admin@123` |
| Student | `student@codeblip.com` | `Student@123` |

Seeding is explicit and repeatable. It inserts missing accounts with salted scrypt password hashes and preserves existing records. The backend rejects development-only accounts and their sessions when `NODE_ENV=production`, and the seed command exits before connecting to MongoDB in that mode. Account roles do not grant access to another participant’s workspace through the classroom API.

## Use the classroom

1. Log in as the admin. Select **Create room**, enter a name, choose HTML/CSS/JavaScript, Node.js or React, and submit. The browser opens the owner's folder in code-server.
2. At the first IDE prompt, enter the local **code-server password**. The classroom account and IDE have separate credentials.
3. Return to [the classroom](http://localhost:3000) and choose **Your rooms and invite codes**. Copy the room code.
4. Open a separate browser profile or private window, log in as the student, and join with the code. That browser opens the student's folder with the room's starter files.
5. Edit a file, return to CodeBlip and rejoin. **Your rooms and invite codes → Open** also reopens a previous workspace.

For the Node.js starter, run `npm start` in the IDE terminal. For React, run `npm install` once and then `npm run dev`. The React starter uses Vite and needs Node.js 20.19+ or 22.12+. Install Node.js and npm **inside the operating system running code-server** to use these commands. In Debian 13, `sudo apt install nodejs npm` provides a suitable runtime. The HTML starter includes `index.html`, `style.css` and `script.js`.

The CodeBlip activity bar icon opens the classroom sidebar. Admins can see presence, browse participant folders, open participant files in the native editor, create/rename/delete files, send announcements, and push a starter file. Use the view title actions for announcements and starter files and the file context menu for file operations. A starter push creates only missing files; existing participant code is skipped. Participants see room information, people, announcements, connection status, and **Leave room**. The IDE status bar shows the room and connection state. Reopen a room from the classroom site to renew an expired IDE session.

## Builds and verification

```sh
npm run lint
npm run build
npm start
```

The build compiles the frontend and backend. `npm start` runs those built artifacts locally. Stop the development launcher before starting the built services on the same ports. To run the packages separately, use `npm run dev -w codeblip-api` and `npm run dev -w codeblip-web`.

The end-to-end test uses a real installed browser, local MongoDB, the running classroom and the authenticated code-server. It uses Edge on Windows and Chrome elsewhere. Set `BROWSER_CHANNEL=chrome` or `BROWSER_CHANNEL=msedge` to select an installed browser. After seeding the accounts, run in PowerShell:

```powershell
$env:CODE_SERVER_PASSWORD = (wsl -d CodeBlip -u classroom -- sed -n 's/^password: //p' /home/classroom/.config/code-server/config.yaml).Trim()
npm run test:flow
Remove-Item Env:CODE_SERVER_PASSWORD
```

On Linux or macOS with the default generated IDE password, run:

```sh
CODE_SERVER_PASSWORD="$(sed -n 's/^password: //p' ~/.config/code-server/config.yaml)" npm run test:flow
```

The test registers a temporary account, checks cookie persistence, logout, mobile layout and dark mode, then signs in with both seed accounts in separate browser contexts. It checks creation, invitation, access control, the VS Code workbench and file explorer, connected CodeBlip sidebars, the admin's native editor opening a participant file, distinct workspace paths, starter files and preservation of edits and deletions across concurrent rejoins. It removes its own test rooms, temporary account and workspace files.

With the local API running, `npm run test:ide -w codeblip-api` checks the admin and seeded student. It verifies room-scoped IDE sessions, participant permissions, Socket.IO presence and notifications, announcements, file editing, version conflicts, starter-file preservation, and leaving a room. It removes its temporary room and workspace. Run `npm run seed` first if the development accounts are missing.

## Storage and local limits

- The backend uses the User, Room, RoomParticipant and Workspace models plus a TTL-indexed Session collection. Browsers receive an opaque, seven-day HttpOnly cookie. MongoDB stores its SHA-256 digest. Logout invalidates the session on the server. The cookie uses SameSite=Lax and enables Secure in production mode.
- A room code contains 60 random bits. A database index enforces uniqueness. Membership and workspace records each have a unique room/user index. A creation request ID lets the client retry the same request.
- The API derives paths from database IDs. It stages the full template in a temporary directory before renaming it to `workspaces/<room-id>/<user-id>/`. Returning participants reuse that directory, including any intentionally empty or modified files.
- **Local testing only.** Everyone who knows the shared IDE password uses the same OS account. The VS Code terminal and folder picker can access anything available to that account. Workspace directories organize files. The folder URL does not enforce authorization. Keep services on loopback or the private WSL virtual interface and do not publish or tunnel this prototype.
- CodeBlip logout ends the classroom session. The separate code-server session remains under code-server's control. Starter dependency installs and programs run manually in its terminal.
- Opening a room creates or renews a random, seven-day IDE bearer session in that user's `.codeblip/session.json` inside the workspace. The backend stores only its SHA-256 digest, checks room membership and room role on every IDE API request and Socket.IO handshake, and invalidates the token when a participant leaves. Never commit or share these session files.
- Remote editor saves carry the version read when the file was opened. If the participant saved a newer version, the admin save returns a conflict and keeps the unsaved editor buffer for review. Renames and deletions also check versions. Files over 700 KB and binary files are outside the classroom editor's scope. Filesystem notifications are best effort and require an active IDE connection; this is not simultaneous collaborative editing.
- **Shared code-server security limit:** all users still use one code-server process and OS account. Anyone with its password can access other workspace directories and their IDE session files from the terminal or file picker. Backend authorization prevents accidental cross-room API use, but it cannot protect a stolen room token in this shared instance. Use separate OS/container isolation and a trusted session handoff before any untrusted or public deployment.

## Source and notices

The application uses the independent upstream code-server distribution. Its bundled VS Code interface, terminal, license and third-party notices stay intact. Keep the release’s `LICENSE` and `ThirdPartyNotices.txt` with any copy. [code-server source and license](https://github.com/coder/code-server) · [VS Code source and license](https://github.com/microsoft/vscode)

DM Sans is self-hosted under the SIL Open Font License. Its notice is available at [the bundled font license](frontend/public/licenses/DM-Sans.txt). Package licenses are included in the installed npm dependencies.
