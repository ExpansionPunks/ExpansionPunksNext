import Link from "next/link";
import { BrandMark } from "@/components/site/BrandMark";
import { NavLinks } from "@/components/site/NavLinks";

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="site-header-inner wrap">
        <Link className="wordmark" href="/">
          <BrandMark size={24} />
          <span>ExpansionPunks</span>
          <span className="wordmark-tag">onchain</span>
        </Link>
        <NavLinks />
      </div>
    </header>
  );
}
