import fs from "fs";
import path from "path";

const appCss = fs.readFileSync(
  path.join(__dirname, "../../../App.css"),
  "utf8",
);

test("authenticated shared CSS keeps resting surfaces flat and semantic", () => {
  expect(appCss).not.toContain("box-shadow:");
  expect(appCss).toContain("outline: 2px solid var(--app-action)");
  expect(appCss).toContain("color: var(--text-light);");
  expect(appCss).not.toContain("rgba(60, 64, 67");
  expect(appCss).not.toContain("color: #80868B;");
});