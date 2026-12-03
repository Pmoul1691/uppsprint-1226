import { isFultonGraceEntryPath, isFultonGraceProgramPath } from "./fultonGraceHost";

test.each(["/program/fulton-grace", "/program/fulton-grace/"])(
  "keeps the brokerage leadership workspace reachable at %s",
  path => expect(isFultonGraceProgramPath(path)).toBe(true),
);

test.each(["/program/oneday", "/program/sober-founders", "/program/fulton-grace-other"])(
  "does not expose another organization's program at %s",
  path => expect(isFultonGraceProgramPath(path)).toBe(false),
);

test.each([
  ["/fulton-grace", ""], ["/fulton-grace/", ""],
  ["/program/fulton-grace", ""], ["/join", "?program=fulton-grace"],
])("recognizes the Fulton Grace entry screen %s", (path, search) => {
  expect(isFultonGraceEntryPath(path, search)).toBe(true);
});

test.each([
  ["/app", ""], ["/join", "?program=oneday"],
  ["/program/oneday", ""], ["/group-spaces/sober-productivity-group", ""],
])("leaves unrelated member screens unchanged at %s", (path, search) => {
  expect(isFultonGraceEntryPath(path, search)).toBe(false);
});
