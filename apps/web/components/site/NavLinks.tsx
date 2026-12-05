"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { WhenMigrationOpen } from "@/components/site/LaunchStatus";
import { navigation, yourPunksLink } from "@/lib/site-data";

const isCurrent = (pathname: string, href: string) => {
  if (href === "/collection" && pathname.startsWith("/punk/")) return true;
  return pathname === href || pathname.startsWith(`${href}/`);
};

export function NavLinks() {
  const pathname = usePathname();
  const onMigrate = isCurrent(pathname, yourPunksLink.href);

  return (
    <nav className="site-nav" aria-label="Main">
      <ul>
        {navigation.map((item) => (
          <li key={item.href}>
            <Link href={item.href} aria-current={isCurrent(pathname, item.href) ? "page" : undefined}>
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
      <WhenMigrationOpen
        fallback={
          <Link
            className="site-nav-action"
            data-open="false"
            href={yourPunksLink.href}
            aria-current={onMigrate ? "page" : undefined}
          >
            {yourPunksLink.label}
          </Link>
        }
      >
        <Link
          className="site-nav-action"
          data-open="true"
          href={yourPunksLink.href}
          aria-current={onMigrate ? "page" : undefined}
        >
          <span className="site-nav-pip" aria-hidden="true" />
          Migrate
        </Link>
      </WhenMigrationOpen>
    </nav>
  );
}
