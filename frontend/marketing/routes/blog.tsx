import BlogIndex from "@/components/blog/BlogIndex";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/blog");
}

export default function BlogRoute() {
  return <BlogIndex />;
}
