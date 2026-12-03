import BodyDoublingAdhdPage from "@/components/BodyDoublingAdhdPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/body-doubling-for-adhd");
}

export default function BodyDoublingForAdhdRoute() {
  return <BodyDoublingAdhdPage />;
}
