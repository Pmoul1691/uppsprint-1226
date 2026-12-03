import UltradianRhythmPage from "@/components/UltradianRhythmPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/ultradian-rhythm-productivity");
}

export default function UltradianRhythmRoute() {
  return <UltradianRhythmPage />;
}
