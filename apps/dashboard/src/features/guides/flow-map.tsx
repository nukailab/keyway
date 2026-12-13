import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  FileCheck2,
  HardDrive,
  KeyRound,
  Laptop,
  Mail,
  MonitorCog,
  Network,
  PanelsTopLeft,
  Server,
  ShieldCheck,
  SquareTerminal,
  type LucideIcon,
} from "lucide-react";
import { useId, useState, type KeyboardEvent } from "react";
import { Button } from "@/ui/button";
import { cn } from "@/ui/lib/utils";
import { Section } from "@/ui/list";
import { text } from "@/ui/tokens";

type Props = { steps: { label: string; detail: string }[] };

const symbols: [RegExp, LucideIcon][] = [
  [/passkey|金鑰|憑證/i, KeyRound],
  [/keyway|portal|入口/i, PanelsTopLeft],
  [/warp|vpn|隧道/i, ShieldCheck],
  [/ssh|termix|終端/i, SquareTerminal],
  [/idrac|遠端主控/i, MonitorCog],
  [/nas|dsm|smb|磁碟|儲存|zfs/i, HardDrive],
  [/k8s|kubernetes|網路|叢集|路由/i, Network],
  [/pve|proxmox|r730|主機|伺服器/i, Server],
  [/vm|虛擬機|裝置|電腦/i, Laptop],
  [/email|信箱|郵件|邀請/i, Mail],
  [/驗證|檢查|確認|完成|驗收/, FileCheck2],
];

export function FlowMap({ steps }: Props) {
  if (!steps.length) return null;
  return <FlowSteps key={JSON.stringify(steps)} steps={steps} />;
}

function FlowSteps({ steps }: Props) {
  const [index, setIndex] = useState(0);
  const detailId = useId();

  function move(event: KeyboardEvent<HTMLButtonElement>, from: number) {
    const to = { ArrowLeft: from - 1, ArrowRight: from + 1, Home: 0, End: steps.length - 1 }[
      event.key
    ];
    if (to === undefined || event.altKey || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    if (!steps[to]) return;
    event.currentTarget.closest("ol")?.querySelectorAll("button")[to]?.focus();
    setIndex(to);
  }

  return (
    <Section caption="操作流程">
      <li className="px-3 pt-4 pb-3">
        <ol className="flex">
          {steps.map(({ label }, i) => {
            const Icon = symbols.find(([pattern]) => pattern.test(label))?.[1] ?? CircleDot;
            const active = index === i;
            return (
              <li key={i} className="relative min-w-0 flex-1">
                {i < steps.length - 1 && (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "pointer-events-none absolute top-6 left-[calc(50%+1.125rem)] flex h-px w-[calc(100%-2.25rem)] items-center justify-end bg-current",
                      i < index ? "text-primary" : "text-muted-foreground/50",
                    )}
                  >
                    <ArrowRight className="size-3.5" />
                  </span>
                )}
                <Button
                  variant="ghost"
                  type="button"
                  className={cn(
                    "h-auto pointer-coarse:h-auto min-h-11 w-full flex-col justify-start gap-1.5 px-0 py-1 whitespace-normal motion-reduce:transition-none",
                    text.subheadline,
                    active ? "font-semibold" : "text-muted-foreground",
                  )}
                  aria-current={active ? "step" : undefined}
                  aria-controls={detailId}
                  onClick={() => setIndex(i)}
                  onKeyDown={(event) => move(event, i)}
                >
                  <span
                    className={cn(
                      "grid size-10 place-items-center rounded-full border-2 border-card motion-safe:transition-colors",
                      active ? "bg-primary text-primary-foreground" : "bg-muted text-foreground",
                    )}
                  >
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <span className="max-w-full px-0.5 text-balance [overflow-wrap:anywhere]">
                    <span className="sr-only">第 {i + 1} 步，</span>
                    {label}
                  </span>
                </Button>
              </li>
            );
          })}
        </ol>
        <div className="mt-2 flex items-center gap-1">
          <div
            id={detailId}
            aria-live="polite"
            aria-atomic="true"
            className="min-w-0 flex-1 px-1 [overflow-wrap:anywhere]"
          >
            <p className={text.headline}>
              <span className="mr-2 font-medium text-muted-foreground tabular-nums">
                {index + 1} / {steps.length}
              </span>
              {steps[index].label}
            </p>
            <p className="mt-1 text-sm leading-relaxed whitespace-pre-line">
              {steps[index].detail}
            </p>
          </div>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-11"
            aria-label="上一步"
            disabled={index === 0}
            onClick={() => setIndex(index - 1)}
          >
            <ChevronLeft aria-hidden="true" className="size-5" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-11"
            aria-label="下一步"
            disabled={index === steps.length - 1}
            onClick={() => setIndex(index + 1)}
          >
            <ChevronRight aria-hidden="true" className="size-5" />
          </Button>
        </div>
      </li>
    </Section>
  );
}
