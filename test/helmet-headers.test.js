"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");

const serverPath = path.join(__dirname, "..", "src", "server.js");

function getFreePort() {
    return new Promise((resolve, reject) => {
        const probe = net.createServer();

        probe.once("error", reject);
        probe.listen(0, "127.0.0.1", () => {
            const { port } = probe.address();
            probe.close(() => resolve(port));
        });
    });
}

function requestHeaders(port) {
    return new Promise((resolve, reject) => {
        const req = http.get(
            { host: "127.0.0.1", port, path: "/", timeout: 1000 },
            (res) => {
                res.resume();
                res.on("end", () => resolve(res.headers));
            }
        );

        req.on("timeout", () => req.destroy(new Error("request timed out")));
        req.on("error", reject);
    });
}

async function waitForServer(port, child) {
    const deadline = Date.now() + 15000;

    while (Date.now() < deadline) {
        if (child.exitCode !== null) {
            throw new Error(`server exited early with code ${child.exitCode}`);
        }

        try {
            return await requestHeaders(port);
        } catch {
            await new Promise((resolve) => setTimeout(resolve, 150));
        }
    }

    throw new Error("server did not start in time");
}

test("helmet omits the deprecated X-XSS-Protection and X-Download-Options headers", async (t) => {
    const port = await getFreePort();
    const child = spawn(process.execPath, [serverPath], {
        env: { ...process.env, PORT: String(port) },
        stdio: "ignore"
    });

    t.after(() => {
        child.kill("SIGTERM");
    });

    const headers = await waitForServer(port, child);

    assert.equal(
        headers["x-xss-protection"],
        undefined,
        "X-XSS-Protection should not be sent after Helmet 8 removed its middleware"
    );
    assert.equal(
        headers["x-download-options"],
        undefined,
        "X-Download-Options should not be sent after Helmet 8 removed its middleware"
    );
    assert.equal(
        headers["cross-origin-embedder-policy"],
        undefined,
        "Cross-Origin-Embedder-Policy should not be sent by default"
    );

    // The remaining Helmet protections must stay in place.
    assert.equal(headers["x-content-type-options"], "nosniff");
    assert.match(headers["content-security-policy"], /default-src 'self'/);
    assert.equal(headers["x-frame-options"], "SAMEORIGIN");
});
