const { spawn } = require("node:child_process");
const http = require("node:http");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const devUrl = "http://127.0.0.1:3000";

function isServerUp() {
  return new Promise((resolve) => {
    http
      .get(`${devUrl}/api/health`, (res) => {
        res.resume();
        resolve(true);
      })
      .on("error", () => resolve(false));
  });
}

async function main() {
  let nextProc = null;
  const alreadyRunning = await isServerUp();

  if (!alreadyRunning) {
    console.log("Starting INDHU local server...");
    nextProc = spawn(
      process.platform === "win32" ? "npm.cmd" : "npm",
      ["run", "dev"],
      { cwd: root, stdio: "inherit", shell: true }
    );
    for (let i = 0; i < 60; i++) {
      if (await isServerUp()) break;
      await new Promise((r) => setTimeout(r, 500));
    }
  }

  const electronBin = require("electron");
  const child = spawn(electronBin, ["."], {
    cwd: root,
    env: { ...process.env, INDHU_DEV_URL: devUrl },
    stdio: "inherit",
  });

  child.on("close", (code) => {
    if (nextProc) nextProc.kill();
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
