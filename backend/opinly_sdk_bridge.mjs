import { createOpinlyClient } from "../frontend/node_modules/@opinly/backend/dist/index.js";

const apiKey = process.env.OPINLY;
if (!apiKey) {
  console.error("Opinly is not configured");
  process.exit(2);
}

const [operation, rawArgs = "{}"] = process.argv.slice(2);
const args = JSON.parse(rawArgs);
const opinly = createOpinlyClient({ apiKey });

try {
  let result;
  if (operation === "posts") {
    result = await opinly.posts(args);
  } else if (operation === "post") {
    result = await opinly.post(args.slug);
  } else {
    throw new Error("Unsupported Opinly operation");
  }
  process.stdout.write(JSON.stringify(result));
} catch (error) {
  console.error(`Opinly SDK request failed: ${error instanceof Error ? error.message : "unknown error"}`);
  process.exit(1);
}