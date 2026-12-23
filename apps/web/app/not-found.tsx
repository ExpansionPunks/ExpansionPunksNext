import type { Metadata } from "next";
import Link from "next/link";
import { LazyMigrateLabel } from "@/components/site/LazyMigrateLabel";
import { PageHeader } from "@/components/ui/PageHeader";

export const metadata: Metadata = {
  title: "Page not found",
};

export default function NotFound() {
  return (
    <>
      <PageHeader
        title="Page not found"
        lead="There is nothing at this address. Punk records live at /punk/10000 to /punk/19999."
      />
      <div className="wrap">
        <ul className="home-doors not-found-doors">
          <li>
            <Link href="/collection">
              <span className="home-door-title">
                Browse the collection
                <span className="home-door-arrow" aria-hidden="true">→</span>
              </span>
            </Link>
          </li>
          <li>
            <Link href="/migrate">
              <span className="home-door-title">
                <LazyMigrateLabel />
                <span className="home-door-arrow" aria-hidden="true">→</span>
              </span>
            </Link>
          </li>
          <li>
            <Link href="/">
              <span className="home-door-title">
                Home
                <span className="home-door-arrow" aria-hidden="true">→</span>
              </span>
            </Link>
          </li>
        </ul>
      </div>
    </>
  );
}
