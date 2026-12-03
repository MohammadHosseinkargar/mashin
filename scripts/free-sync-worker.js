#!/usr/bin/env node
"use strict";

/**
 * راه‌انداز همگام‌سازی رایگان:
 * - collector: دریافت مستقیم DubiCars با مرورگر واقعی و add/update از طریق API سایت
 * - health worker: فقط پس از تأیید حذف آگهی در منبع، وضعیت آن را unavailable می‌کند
 *
 * هیچ‌کدام از این دو مسیر از Apify استفاده نمی‌کنند.
 */
const { spawn } = require("child_process");
const path = require("path");

const root = path.resolve(__dirname, "..");
const children = [
  spawn(process.execPath, [path.join(__dirname, "collector.mjs")], { cwd: root, stdio: "inherit", env: process.env }),
  spawn(process.execPath, [path.join(root, "src", "lib", "vehicles-health-check", "runner.js")], { cwd: root, stdio: "inherit", env: process.env }),
];

let stopping = false;
function stop(signal) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill(signal);
}
process.on("SIGINT", () => stop("SIGINT"));
process.on("SIGTERM", () => stop("SIGTERM"));

for (const child of children) {
  child.on("exit", (code, signal) => {
    if (!stopping) {
      console.error(`[free-sync] worker stopped (${signal ?? code ?? "unknown"}); stopping the other worker.`);
      stop("SIGTERM");
      process.exitCode = code || 1;
    }
  });
}
