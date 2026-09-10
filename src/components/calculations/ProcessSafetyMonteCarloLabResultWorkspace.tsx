import { useMemo, useState } from "react";
import { api } from "./portal-api";
import type { CaseRecord } from "./types";
import "./ProcessSafetyMonteCarloLab.css";

type Props = { result: any; isCurrent: boolean; onExport?: (format: "json"|"csv") => void; onRerun?: () => void };

function ObjectTable({ value }: { value: any }) {
  if (!value) return <p>No data.</p>;
  const rows = Array.isArray(value) ? value : Object.entries(value).map(([key,val])=>({key,value:val}));
  if (!rows.length) return <p>No data.</p>;
  const keys = Array.from(new Set(rows.flatMap((r:any)=>Object.keys(r))));
  return <div className="psmcl-table-scroll"><table><thead><tr>{keys.map(k=><th key={k}>{k}</th>)}</tr></thead><tbody>{rows.map((r:any,i:number)=><tr key={i}>{keys.map(k=><td key={k}>{typeof r[k] === "object" ? JSON.stringify(r[k]) : String(r[k] ?? "")}</td>)}</tr>)}</tbody></table></div>;
}

function ProcessSafetyMonteCarloLabResultView({ result, isCurrent, onExport, onRerun }: Props) {
  const [tab,setTab]=useState("Summary");
  const tabs=useMemo(()=>["Summary","Deterministic","Time Series","Uncertainty","Sensitivity","Assumptions & Warnings","Calculation Log","Exports"],[]);
  const det=result?.module_result?.deterministic;
  const unc=result?.module_result?.uncertainty;
  return <div className="psmcl-results">
    <div className={isCurrent?"psmcl-current":"psmcl-stale"}><strong>{isCurrent?"CURRENT RESULT":"STALE RESULT"}</strong>{!isCurrent && <><span> Inputs have changed since this result was produced.</span><button onClick={onRerun}>Run updated inputs</button></>}</div>
    <div className="psmcl-warning"><strong>Development status</strong><p>{result?.warning}</p></div>
    <nav>{tabs.map(t=><button key={t} className={tab===t?"active":""} onClick={()=>setTab(t)}>{t}</button>)}</nav>
    {tab==="Summary" && <><div className="psmcl-cards">{(result?.metrics??[]).map((m:any)=><div className="psmcl-card" key={m.key}><small>{m.label}</small><strong>{String(m.value)}</strong><span>{m.unit}</span></div>)}</div><h4>Key warnings</h4><ObjectTable value={result?.warnings}/><h4>Reproducibility</h4><ObjectTable value={result?.hashes}/></>}
    {tab==="Deterministic" && <><h4>Nominal deterministic result</h4><ObjectTable value={det?.details}/><h4>Quality checks</h4><ObjectTable value={det?.quality_checks}/><p>All authoritative numeric values shown here come from the backend result object; the React component performs no engineering recalculation.</p></>}
    {tab==="Time Series" && <ObjectTable value={result?.time_series}/>} 
    {tab==="Uncertainty" && <>{unc ? <><h4>Sampling evidence</h4><ObjectTable value={{sampling_method:unc.sampling_method, random_seed:unc.random_seed, sample_count_planned:unc.sample_count_planned, sample_count_successful:unc.sample_count_successful, sample_count_failed:unc.sample_count_failed, failed_fraction:unc.failed_fraction, sample_plan_hash:unc.sample_plan_hash}}/><h4>Output summaries</h4><ObjectTable value={unc.output_summaries}/><h4>Convergence</h4><ObjectTable value={unc.convergence}/><p>Use the portal's existing local chart stack to render backend-provided histogram/ECDF/convergence series when integrated.</p></> : <p>Uncertainty was not enabled for this run.</p>}</>}
    {tab==="Sensitivity" && <>{unc?.sensitivity ? <ObjectTable value={unc.sensitivity}/> : <p>Sensitivity is unavailable because no compatible uncertainty run exists.</p>}</>}
    {tab==="Assumptions & Warnings" && <><h4>Assumptions</h4><ObjectTable value={(result?.assumptions??[]).map((x:any)=>({assumption:x}))}/><h4>Warnings</h4><ObjectTable value={result?.warnings}/></>}
    {tab==="Calculation Log" && <ObjectTable value={result?.calculation_log}/>} 
    {tab==="Exports" && <><p>JSON and CSV are downloaded from stored export files. PDF, DOCX, and XLSX exporters are unavailable in this build.</p><div className="psmcl-actions">{(["json","csv"] as const).map(f=><button key={f} onClick={()=>onExport?.(f)}>{f.toUpperCase()}</button>)}{(["xlsx","docx","pdf"] as const).map(f=><button key={f} disabled>{f.toUpperCase()} unavailable</button>)}</div><ObjectTable value={result?.export_metadata}/></>}
  </div>;
}

export function ProcessSafetyMonteCarloLabResultWorkspace({ caseRecord }: { caseRecord: CaseRecord }) {
  const result = caseRecord.result?.summary;
  const isCurrent = Boolean(
    caseRecord.result &&
    caseRecord.latestRun?.status === "success" &&
    caseRecord.latestRun.inputVersion === caseRecord.inputVersion,
  );
  const download = (format: "json"|"csv") => {
    void api.downloadCaseExport(caseRecord.id, format, `${caseRecord.title}.${format}`);
  };
  if (!result) {
    return <p>No Process Safety Monte Carlo Lab result has been saved yet.</p>;
  }
  return <ProcessSafetyMonteCarloLabResultView result={result} isCurrent={isCurrent} onExport={download} />;
}
