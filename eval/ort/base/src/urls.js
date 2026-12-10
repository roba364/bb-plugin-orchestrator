import { slugify } from "./slug.js";

export function postUrl(title) {
  return `/posts/${slugify(title)}`;
}
