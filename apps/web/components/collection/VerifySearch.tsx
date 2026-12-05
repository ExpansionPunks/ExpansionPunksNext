"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { TOKEN_COUNT, TOKEN_MIN, isTokenId } from "./catalogue";

/** Opens a punk's record at its verification section. */
export function VerifySearch() {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [hint, setHint] = useState<string | null>(null);

  return (
    <form
      className="cat-jump cat-verify-search"
      onSubmit={(event) => {
        event.preventDefault();
        const id = Number(value.trim().replace(/^#/, ""));
        if (!isTokenId(id)) {
          setHint(`Punk IDs run from ${TOKEN_MIN} to ${TOKEN_MIN + TOKEN_COUNT - 1}.`);
          return;
        }
        setHint(null);
        router.push(`/punk/${id}#verification`);
      }}
    >
      <label htmlFor="verify-id">Check one punk yourself</label>
      <div>
        <input id="verify-id" inputMode="numeric" autoComplete="off" placeholder="10036" value={value} onChange={(event) => setValue(event.target.value)} />
        <button className="btn btn-secondary" type="submit">
          Check
        </button>
      </div>
      {hint ? <p className="small secondary" role="alert">{hint}</p> : null}
    </form>
  );
}
