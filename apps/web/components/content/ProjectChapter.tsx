import Link from "next/link";
import type { ReactNode } from "react";
import { Plate } from "@/components/ui/Plate";
import { Section } from "@/components/ui/Section";
import styles from "./content.module.css";

export type ChapterPlate = { tokenId: number; caption: string };

type ProjectChapterProps = {
  id: string;
  title: string;
  plates?: ChapterPlate[];
  children: ReactNode;
};

/** One /project section: serif prose on the left, up to two linked plates beside it. */
export function ProjectChapter({ id, title, plates = [], children }: ProjectChapterProps) {
  return (
    <Section id={id} title={title}>
      <div className={plates.length > 0 ? styles.chapter : styles.chapterSingle}>
        <div className="prose prose-serif">{children}</div>
        {plates.length > 0 ? (
          <div className={styles.plates}>
            {plates.map((plate) => (
              <Link key={plate.tokenId} href={`/punk/${plate.tokenId}`} className={styles.plateLink}>
                <Plate tokenId={plate.tokenId} scale={8} caption={plate.caption} />
              </Link>
            ))}
          </div>
        ) : null}
      </div>
    </Section>
  );
}
