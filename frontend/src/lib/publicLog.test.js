import {
  handleError,
  linkedInShareUrl,
  publicLogShareText,
  publicLogUrl,
  xShareUrl,
} from "./publicLog";

test("handle rules mirror the server", () => {
  expect(handleError("maya-k3f9")).toBe("");
  expect(handleError(" Maya-K3F9 ")).toBe("");
  expect(handleError("ab")).toMatch(/3–30/);
  expect(handleError("a".repeat(31))).toMatch(/3–30/);
  expect(handleError("maya_k")).toMatch(/lowercase/);
  expect(handleError("-maya")).toMatch(/lowercase/);
  expect(handleError("ma--ya")).toMatch(/single hyphens/);
  expect(handleError("admin")).toMatch(/reserved/);
  expect(handleError("api")).toMatch(/reserved/);
});

test("builds public and share URLs", () => {
  const url = publicLogUrl("Maya-K3F9", "https://upsprint.io/");
  expect(url).toBe("https://upsprint.io/log/maya-k3f9");
  expect(linkedInShareUrl(url)).toBe(
    "https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2Fupsprint.io%2Flog%2Fmaya-k3f9",
  );
  const x = xShareUrl(url, publicLogShareText(5));
  expect(x.startsWith("https://twitter.com/intent/tweet?text=")).toBe(true);
  expect(x).toContain("&url=https%3A%2F%2Fupsprint.io%2Flog%2Fmaya-k3f9");
  expect(decodeURIComponent(x)).toContain("5-day Sprint streak");
});
