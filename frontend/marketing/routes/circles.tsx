import { redirect } from "react-router";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/circles");
}

export function loader() {
  return redirect("/community", 301);
}

export default function CirclesRoute() {
  return null;
}
