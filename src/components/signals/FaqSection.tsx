import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import type { Faq } from "../../data/types";
import { cn } from "../../utils/cn";

export function FaqSection({
  faqs,
  label,
  id = "faq",
}: {
  faqs: Faq[];
  label: string;
  id?: string;
}) {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <section className="section section--faq" id={id}>
      <div className="container faq-layout">
        <div className="faq-intro">
          <span className="eyebrow">
            <span className="eyebrow-line" aria-hidden="true" />
            Questions, answered
          </span>
          <h2>Before you act on a {label} signal</h2>
          <p>
            The useful questions are usually about timing, risk and what the tool
            actually does. These answers apply to the whole demonstration.
          </p>
          <div className="faq-note">
            <strong>Still unsure?</strong>
            <span>
              Re-read the risk note in the footer. This demo does not provide
              personalised advice or live support.
            </span>
          </div>
        </div>

        <div className="faq-list">
          {faqs.map((faq, index) => {
            const open = openIndex === index;
            return (
              <div className={cn("faq-item", open && "is-open")} key={faq.question}>
                <button
                  type="button"
                  className="faq-question"
                  aria-expanded={open}
                  aria-controls={`faq-answer-${index}`}
                  onClick={() => setOpenIndex(open ? null : index)}
                >
                  <span>{faq.question}</span>
                  {open ? <Minus size={18} /> : <Plus size={18} />}
                </button>
                {open && (
                  <div className="faq-answer" id={`faq-answer-${index}`}>
                    {faq.answer}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
