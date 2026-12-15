"use client";

import Link from "next/link";
import type { ComponentProps } from "react";
import { GlassButton, type GlassButtonProps } from "@/components/liquid-glass/glass-button";

export function Button({ material = "tinted", ...props }: GlassButtonProps) {
  return <GlassButton material={material} {...props} />;
}

type LinkProps = ComponentProps<typeof Link> & Pick<GlassButtonProps, "material" | "size" | "pull">;

export function GlassLink({ material, size, pull, ...props }: LinkProps) {
  return (
    <Button asChild material={material} size={size} pull={pull}>
      <Link {...props} />
    </Button>
  );
}
