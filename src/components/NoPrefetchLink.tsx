import NextLink from "next/link";
import type { ComponentProps } from "react";

/** next/link without background prefetching: list pages have hundreds of links and each prefetch is a server render. */
export default function Link(props: ComponentProps<typeof NextLink>) {
  return <NextLink prefetch={false} {...props} />;
}
