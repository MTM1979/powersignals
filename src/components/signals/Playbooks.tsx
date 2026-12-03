import { ArrowUpRight } from "lucide-react";
import type { Playbook } from "../../data/types";
import { SectionHeader } from "../ui/SectionHeader";

export function Playbooks({ playbooks }: { playbooks: Playbook[] }) {
  return (
    <section className="section section--playbooks" id="playbooks">
      <div className="container">
        <SectionHeader
          eyebrow="Desk playbooks"
          title="How traders use the board"
          description="Three illustrative routines, not endorsements or performance claims. The common thread is a narrower process and a visible risk boundary."
          actions={<span className="sample-badge">Illustrative workflows</span>}
        />
        <div className="playbook-grid">
          {playbooks.map((playbook, index) => (
            <article className="playbook-card" key={playbook.title}>
              <div className="playbook-top">
                <span className="playbook-index">0{index + 1}</span>
                <span className="playbook-label">{playbook.label}</span>
              </div>
              <h3>{playbook.title}</h3>
              <p>{playbook.body}</p>
              <div className="tag-row">
                {playbook.tags.map((tag) => (
                  <span className="tag" key={tag}>
                    {tag}
                  </span>
                ))}
              </div>
              <span className="playbook-arrow" aria-hidden="true">
                <ArrowUpRight size={17} />
              </span>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
