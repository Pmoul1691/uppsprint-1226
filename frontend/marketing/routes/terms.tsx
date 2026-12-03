import TermsOfService from "@/components/TermsOfService";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/terms");
}

export default function TermsRoute() {
  return <TermsOfService />;
}
