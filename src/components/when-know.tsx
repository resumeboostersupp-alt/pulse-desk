// card42: "When will we know?", the small part under the bet cards. It draws the words of src/lib/card42/words.ts and nothing else:
// the day each kind is checked, how many bets are counted and needed. Never a result, a share that won, or a sum of money.
import { Fold } from "@/components/ui/fold";
import { clock } from "@/lib/kpm157/words";
import { ABOUT, ANSWERS, ENOUGH, HAPPENS, OTHERS, OTHERS_ABOUT, TITLE, type Line, type WhenView } from "@/lib/card42/words";

const Lines = ({ lines }: { lines: readonly Line[] }) => (
  <ul className="divide-y divide-border">
    {lines.map((l) => (
      <li key={l.id} className="py-2" data-when-kind={l.id}>
        <p className="flex flex-wrap justify-between gap-x-3 font-medium"><span>{l.name}</span> <span className="whitespace-nowrap">{l.day}</span></p>
        <p className="text-muted">{l.text}</p>
      </li>
    ))}
  </ul>
);

export function WhenKnow({ view }: { view: WhenView }) {
  return (
    <section className="space-y-2 text-sm" data-when-know="">
      <h3 className="font-medium">{TITLE}</h3>
      <p className="text-muted">{ABOUT}</p>
      <p>{view.lead}</p>
      <Lines lines={view.cards} />
      <p className="text-muted">{ENOUGH} Counted {clock(view.at)}.</p>
      <Fold summary={HAPPENS} inset lazy>
        <dl className="space-y-2">
          {ANSWERS.map((a) => <div key={a.name}><dt className="font-medium">{a.name}</dt><dd className="text-muted">{a.text}</dd></div>)}
        </dl>
      </Fold>
      <Fold summary={OTHERS} inset lazy>
        <p className="text-muted">{OTHERS_ABOUT}{view.othersMore ? ` ${view.othersMore}` : ""}</p>
        <Lines lines={view.others} />
      </Fold>
    </section>
  );
}
