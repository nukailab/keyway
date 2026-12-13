import { useId, useState } from "react";
import { ClipboardCheck, MapPin, OctagonAlert } from "lucide-react";
import { cn } from "@/ui/lib/utils";
import { Section } from "@/ui/list";
import { Segmented } from "@/ui/segmented";

// Dell PowerEdge R730 Technical Guide, pp. 13–14, figures 2 and 5.
// Hit areas cover groups, not individual drives or the host's configured interfaces.
const parts = {
  panel: {
    label: "面板",
    where: "正面左上方的 LCD 與控制鍵。",
    check: "先核對機身服務標籤，再記下 LCD 的錯誤碼，對照 iDRAC 系統事件記錄。",
    stop: "主機身分不明時，請勿按下電源鍵或重設鍵。",
  },
  disks: {
    label: "硬碟槽",
    where: "正面右側有兩組各 8 個 2.5 吋槽位。圖中不表示已裝滿。",
    check: "核對告警中的磁碟序號、控制器槽號與實體標籤，再確認儲存池健康狀態。",
    stop: "序號對不上、另有磁碟異常或正在重建時，請勿拔碟。不要依系統裝置名稱猜槽號。",
  },
  idrac: {
    label: "iDRAC",
    where: "背面左下方有專用管理埠。實際連線也可能共用主機網路。",
    check: "先查 iDRAC 的網路介面選擇，再核對埠標示、線標和交換器端連線。",
    stop: "無法確認管理路徑或缺少備援連線時，請勿拔線或切換介面。",
  },
  network: {
    label: "網路",
    where: "背面下方靠中央是主機網路子卡，埠數與外型依配置而異。",
    check: "比對網卡 MAC、交換器埠和 PVE 橋接設定，確認哪些連線承載虛擬機或儲存流量。",
    stop: "未確認備援或共用 iDRAC 的情況前，請勿停用網卡或拔線測試。",
  },
  power: {
    label: "電源",
    where: "背面右下方有兩個電源供應器位置，圖示為雙電源配置。",
    check: "在 iDRAC 查看每個電源的輸入、健康與冗餘狀態，再逐一核對電源線標籤。",
    stop: "只剩一路供電或冗餘不明時，請勿拔除電源。兩顆電源也可能接在同一迴路。",
  },
};

const sides = {
  front: [
    { part: "panel", width: 30 },
    { part: "disks", width: 70 },
  ],
  rear: [
    { part: "idrac", width: 24 },
    { part: "network", width: 33 },
    { part: "power", width: 43 },
  ],
} as const;
type Side = keyof typeof sides;

function Front() {
  return (
    <>
      <rect x="15" y="12" width="158" height="88" rx="9" fill="#f8fbff" />
      <circle cx="36" cy="32" r="9" stroke="#8194ae" strokeWidth="4" fill="none" />
      <rect x="57" y="22" width="103" height="21" rx="5" fill="#bce2ff" />
      <path d="M67 32h45m9 0h13" stroke="#437cbe" strokeWidth="5" strokeLinecap="round" />
      {[57, 70, 83].map((y) => (
        <path
          key={y}
          d={`M32 ${y}h126`}
          stroke="#9eafc5"
          strokeDasharray="1 13"
          strokeWidth="6"
          strokeLinecap="round"
        />
      ))}
      <rect x="184" y="10" width="404" height="92" rx="8" fill="#485b75" />
      {Array.from({ length: 16 }, (_, i) => (
        <g key={i} transform={`translate(${190 + i * 24 + (i >= 8 ? 8 : 0)} 16)`}>
          <rect width="20" height="80" rx="5" fill="#eaf0f9" />
          <circle cx="10" cy="11" r="4" fill="#5c6c82" />
          <rect x="5" y="23" width="10" height="47" rx="5" fill="#bac8da" />
        </g>
      ))}
    </>
  );
}

function Rear() {
  return (
    <>
      {[0, 1, 2].map((i) => (
        <path
          key={i}
          d={`M25 ${16 + i * 14}h285`}
          stroke="#8194ae"
          strokeWidth="8"
          strokeDasharray="14 5"
        />
      ))}
      <rect x="17" y="61" width="121" height="37" rx="6" fill="#f8fbff" />
      <rect x="76" y="70" width="51" height="19" rx="6" fill="#719acd" />
      <rect x="153" y="61" width="178" height="37" rx="6" fill="#f8fbff" />
      {[29, 163, 205, 247, 289].map((x) => (
        <path
          key={x}
          transform={`translate(${x} 69)`}
          d="M0 0h32v17H22v5H10v-5H0Z"
          fill="#354960"
        />
      ))}
      {[350, 470].map((x) => (
        <g key={x} transform={`translate(${x} 32)`}>
          <rect width="112" height="67" rx="7" fill="#485b75" />
          <path d="M9 19l6 -6h25l6 6v32H9Z" fill="#243144" stroke="#bac8da" strokeWidth="3" />
          <path d="M20 33v9m7 -17v9m7 -1v9" stroke="#e5ebf3" strokeWidth="3" />
          {[9, 16, 23].map((r) => (
            <circle key={r} cx="80" cy="33" r={r} stroke="#bac8da" fill="none" strokeWidth="3" />
          ))}
        </g>
      ))}
    </>
  );
}

export function MachineMap() {
  const [side, setSide] = useState<Side>("front");
  const [selected, select] = useState<keyof typeof parts>("disks");
  const detail = parts[selected];
  const id = useId();
  return (
    <Section caption="PowerEdge R730" footer="機身示意圖，僅供定位。點選區域不會操作設備。">
      <li className="px-4 py-4">
        <div className="mx-auto max-w-2xl">
          <div className="mb-4 flex justify-center">
            <Segmented<Side>
              label="機身方向"
              value={side}
              options={[
                { value: "front", label: "正面" },
                { value: "rear", label: "背面" },
              ]}
              onChange={(next) => {
                if (next === side) return;
                setSide(next);
                select(sides[next][0].part);
              }}
            />
          </div>
          <div className="relative">
            <svg viewBox="0 0 600 118" className="block w-full" aria-hidden="true">
              <rect width="600" height="118" rx="16" fill="#c9d3e1" />
              <rect width="600" height="112" rx="16" fill="#e5ebf3" />
              {side === "front" ? <Front /> : <Rear />}
            </svg>
            <div className="absolute inset-0 flex">
              {sides[side].map(({ part, width }) => (
                <button
                  key={part}
                  type="button"
                  style={{ width: width + "%" }}
                  aria-pressed={part === selected}
                  aria-controls={id}
                  onClick={() => select(part)}
                  className={cn(
                    "relative min-h-11 cursor-pointer rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring motion-safe:transition-colors",
                    selected === part ? "bg-link/10 ring-2 ring-link" : "hover:bg-link/10",
                  )}
                >
                  <span
                    className={cn(
                      "absolute inset-x-0 top-full mt-2 text-sm",
                      selected === part ? "font-semibold text-link" : "text-muted-foreground",
                    )}
                  >
                    {parts[part].label}
                  </span>
                </button>
              ))}
            </div>
          </div>
          <div
            id={id}
            aria-live="polite"
            aria-atomic="true"
            className="mt-12 space-y-2 text-sm leading-relaxed"
          >
            <p className="flex gap-2">
              <MapPin aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <span>
                <strong>{detail.label}</strong> · {detail.where}
              </span>
            </p>
            <p className="flex gap-2">
              <ClipboardCheck
                aria-hidden
                className="mt-0.5 size-4 shrink-0 text-muted-foreground"
              />
              <span>
                <span className="sr-only">檢查</span>
                {detail.check}
              </span>
            </p>
            <p className="flex gap-2">
              <OctagonAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
              <span>
                <span className="sr-only">停手條件</span>
                {detail.stop}
              </span>
            </p>
          </div>
        </div>
      </li>
    </Section>
  );
}
