import { useParams } from "react-router";
import ArticleLayout from "@/components/blog/ArticleLayout";
import { pageMeta } from "../seo";

export function meta({ params }: { params: { slug?: string } }) {
  return pageMeta("/blog/" + (params.slug ?? ""));
}

// One dynamic route module; each concrete /blog/<slug> is prerendered (enumerated
// in react-router.config.ts) and matched here via the slug param.
export default function BlogArticleRoute() {
  const { slug } = useParams();
  return <ArticleLayout slug={slug} />;
}
