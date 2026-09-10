import "./ProcessSafetyMonteCarloLab.css";

type Props = {
  schema?: unknown;
  values: Record<string, any>;
  onChange: (name: string, value: any) => void;
  caseId?: number;
};

const DEV_WARNING = "The module is in development and not finalised. Results are intended for preliminary engineering screening and methodology review until the module has completed formal checking, validation, and approval.";

function cloneSet(obj: any, path: string[], value: any) {
  const copy = structuredClone(obj ?? {});
  let cursor = copy;
  path.slice(0, -1).forEach((key) => { cursor[key] ??= {}; cursor = cursor[key]; });
  cursor[path[path.length - 1]] = value;
  return copy;
}

function Num({ label, value, unit, onChange, help }: { label: string; value: any; unit?: string; onChange: (v: number) => void; help?: string }) {
  return <label className="psmcl-field"><span>{label}</span><div className="psmcl-input-row"><input type="number" value={value ?? ""} onChange={e => onChange(Number(e.target.value))}/>{unit && <span className="psmcl-unit">{unit}</span>}</div>{help && <small>{help}</small>}</label>;
}

function Text({ label, value, onChange, area=false }: { label:string; value:any; onChange:(v:string)=>void; area?:boolean }) {
  return <label className="psmcl-field"><span>{label}</span>{area ? <textarea value={value ?? ""} onChange={e=>onChange(e.target.value)}/> : <input value={value ?? ""} onChange={e=>onChange(e.target.value)}/>}</label>;
}

export function ProcessSafetyMonteCarloLabManualForm(props: Props) {
  const p = props.values ?? {};
  const mode = p.calculation_type ?? "release";
  const set = (path: string[], v: any) => {
    const next = cloneSet(p, path, v);
    props.onChange(path[0], next[path[0]]);
  };
  const u = p.uncertainty ?? { enabled: false };
  const errors: Array<{ field?: string; message: string }> = [];

  const addLopaRow = (group: string, row: any) => set(["lopa_sis", group], [...(p.lopa_sis?.[group] ?? []), row]);
  const addObservation = () => set(["weibull","observations"], [...(p.weibull?.observations ?? []), { observation_id: crypto.randomUUID(), time_value: 1, event_observed: true, frequency_weight: 1 }]);
  const addUncertain = () => set(["uncertainty","uncertain_inputs"], [...(u.uncertain_inputs ?? []), { variable_id: `var-${(u.uncertain_inputs ?? []).length+1}`, input_path: mode === "release" ? "release.discharge_coefficient" : "", display_name: "New uncertain input", distribution: "uniform", parameters: { minimum: 0, maximum: 1 }, source_reference: "", source_quality: "illustrative", enabled: true }]);

  return <div className="psmcl-form">
    <div className="psmcl-warning"><strong>Development status</strong><p>{DEV_WARNING}</p></div>
    <section><h3>1. Case and calculation type</h3>
      <Text label="Project name" value={p.project?.project_name} onChange={v=>set(["project","project_name"],v)}/>
      <Text label="Case name" value={p.project?.case_name} onChange={v=>set(["project","case_name"],v)}/>
      <Text label="Case purpose" area value={p.project?.case_purpose} onChange={v=>set(["project","case_purpose"],v)}/>
      <div className="psmcl-radio-row">{["release","blowdown","lopa_sis","weibull"].map(x=><label key={x}><input type="radio" checked={mode===x} onChange={()=>set(["calculation_type"],x)}/>{x.replace("_"," / ")}</label>)}</div>
    </section>
    <section><h3>2. Engineering basis</h3><Text label="Basis notes" area value={p.basis?.basis_notes} onChange={v=>set(["basis","basis_notes"],v)}/><Text label="Assumption notes" area value={p.basis?.assumption_notes} onChange={v=>set(["basis","assumption_notes"],v)}/></section>

    {mode === "release" && <section><h3>3. Release calculation inputs</h3>
      <div className="psmcl-radio-row">{["gas","liquid"].map(x=><label key={x}><input type="radio" checked={(p.release?.release_phase??"gas")===x} onChange={()=>set(["release","release_phase"],x)}/>{x}</label>)}</div>
      <Num label="Orifice diameter" unit="m" value={p.release?.orifice_diameter_m} onChange={v=>set(["release","orifice_diameter_m"],v)}/>
      <Num label="Discharge coefficient" unit="-" value={p.release?.discharge_coefficient} onChange={v=>set(["release","discharge_coefficient"],v)} help="Example default is not a universal design value."/>
      <Num label="Upstream pressure" unit="Pa abs" value={p.release?.upstream_pressure_abs_pa} onChange={v=>set(["release","upstream_pressure_abs_pa"],v)}/>
      <Num label="Downstream pressure" unit="Pa abs" value={p.release?.downstream_pressure_abs_pa} onChange={v=>set(["release","downstream_pressure_abs_pa"],v)}/>
      {(p.release?.release_phase??"gas") === "gas" ? <>
        <Num label="Upstream temperature" unit="K" value={p.release?.upstream_temperature_k} onChange={v=>set(["release","upstream_temperature_k"],v)}/>
        <Num label="Molecular weight" unit="kg/mol" value={p.release?.molecular_weight_kg_per_mol} onChange={v=>set(["release","molecular_weight_kg_per_mol"],v)}/>
        <Num label="Heat-capacity ratio gamma" unit="-" value={p.release?.heat_capacity_ratio} onChange={v=>set(["release","heat_capacity_ratio"],v)}/>
        <Num label="Compressibility factor Z" unit="-" value={p.release?.compressibility_factor} onChange={v=>set(["release","compressibility_factor"],v)} help="Constant-Z screening assumption."/>
      </> : <>
        <Num label="Liquid density" unit="kg/m3" value={p.release?.liquid_density_kg_m3} onChange={v=>set(["release","liquid_density_kg_m3"],v)}/>
        <Num label="Elevation head" unit="m" value={p.release?.elevation_head_m} onChange={v=>set(["release","elevation_head_m"],v)}/>
        <Num label="Vapour pressure" unit="Pa abs" value={p.release?.vapour_pressure_abs_pa} onChange={v=>set(["release","vapour_pressure_abs_pa"],v)} help="Used only for applicability warning; flashing is not modelled."/>
      </>}
      <Num label="Constant-condition duration" unit="s" value={p.release?.duration_s} onChange={v=>set(["release","duration_s"],v)}/>
    </section>}

    {mode === "blowdown" && <section><h3>3. Blowdown / inventory depletion inputs</h3>
      <div className="psmcl-radio-row">{["gas","liquid"].map(x=><label key={x}><input type="radio" checked={(p.blowdown?.inventory_phase??"gas")===x} onChange={()=>set(["blowdown","inventory_phase"],x)}/>{x}</label>)}</div>
      <Num label="Vessel volume" unit="m3" value={p.blowdown?.vessel_volume_m3} onChange={v=>set(["blowdown","vessel_volume_m3"],v)}/>
      <Num label="Orifice diameter" unit="m" value={p.blowdown?.orifice_diameter_m} onChange={v=>set(["blowdown","orifice_diameter_m"],v)}/>
      <Num label="Discharge coefficient" unit="-" value={p.blowdown?.discharge_coefficient} onChange={v=>set(["blowdown","discharge_coefficient"],v)}/>
      <Num label="Backpressure" unit="Pa abs" value={p.blowdown?.backpressure_abs_pa} onChange={v=>set(["blowdown","backpressure_abs_pa"],v)}/>
      {(p.blowdown?.inventory_phase??"gas") === "gas" ? <>
        <Num label="Initial pressure" unit="Pa abs" value={p.blowdown?.initial_pressure_abs_pa} onChange={v=>set(["blowdown","initial_pressure_abs_pa"],v)}/>
        <Num label="Target pressure" unit="Pa abs" value={p.blowdown?.target_pressure_abs_pa} onChange={v=>set(["blowdown","target_pressure_abs_pa"],v)}/>
        <Num label="Initial temperature" unit="K" value={p.blowdown?.initial_temperature_k} onChange={v=>set(["blowdown","initial_temperature_k"],v)}/>
        <select value={p.blowdown?.thermal_model??"adiabatic"} onChange={e=>set(["blowdown","thermal_model"],e.target.value)}><option value="adiabatic">Adiabatic</option><option value="isothermal">Isothermal</option><option value="constant_ua">Constant UA</option></select>
        {(p.blowdown?.thermal_model??"adiabatic") === "constant_ua" && <><Num label="Ambient temperature" unit="K" value={p.blowdown?.ambient_temperature_k} onChange={v=>set(["blowdown","ambient_temperature_k"],v)}/><Num label="UA" unit="W/K" value={p.blowdown?.ua_w_per_k} onChange={v=>set(["blowdown","ua_w_per_k"],v)}/></>}
        <Num label="Molecular weight" unit="kg/mol" value={p.blowdown?.molecular_weight_kg_per_mol} onChange={v=>set(["blowdown","molecular_weight_kg_per_mol"],v)}/><Num label="gamma" unit="-" value={p.blowdown?.heat_capacity_ratio} onChange={v=>set(["blowdown","heat_capacity_ratio"],v)}/><Num label="Z" unit="-" value={p.blowdown?.compressibility_factor} onChange={v=>set(["blowdown","compressibility_factor"],v)}/>
      </> : <><Num label="Liquid density" unit="kg/m3" value={p.blowdown?.liquid_density_kg_m3} onChange={v=>set(["blowdown","liquid_density_kg_m3"],v)}/><Num label="Initial liquid mass" unit="kg" value={p.blowdown?.initial_liquid_mass_kg} onChange={v=>set(["blowdown","initial_liquid_mass_kg"],v)}/><Num label="Vessel area" unit="m2" value={p.blowdown?.vessel_area_m2} onChange={v=>set(["blowdown","vessel_area_m2"],v)}/><Num label="Outlet elevation" unit="m" value={p.blowdown?.outlet_elevation_m} onChange={v=>set(["blowdown","outlet_elevation_m"],v)}/><Num label="Blanket pressure" unit="Pa abs" value={p.blowdown?.blanket_pressure_abs_pa} onChange={v=>set(["blowdown","blanket_pressure_abs_pa"],v)}/></>}
      <details><summary>Advanced numerical controls</summary><Num label="Maximum simulation time" unit="s" value={p.blowdown?.max_simulation_time_s} onChange={v=>set(["blowdown","max_simulation_time_s"],v)}/><Num label="Maximum solver step" unit="s" value={p.blowdown?.max_step_s} onChange={v=>set(["blowdown","max_step_s"],v)}/><Num label="Relative tolerance" unit="-" value={p.blowdown?.rtol} onChange={v=>set(["blowdown","rtol"],v)}/><Num label="Absolute tolerance" unit="-" value={p.blowdown?.atol} onChange={v=>set(["blowdown","atol"],v)}/><Num label="Output interval" unit="s" value={p.blowdown?.output_interval_s} onChange={v=>set(["blowdown","output_interval_s"],v)}/></details>
    </section>}

    {mode === "lopa_sis" && <section><h3>3. LOPA / SIS screening inputs</h3><Text label="Scenario description" area value={p.lopa_sis?.scenario_description} onChange={v=>set(["lopa_sis","scenario_description"],v)}/><Num label="Initiating-event frequency" unit="1/year" value={p.lopa_sis?.initiating_event_frequency_per_year} onChange={v=>set(["lopa_sis","initiating_event_frequency_per_year"],v)}/><Num label="Target frequency" unit="1/year" value={p.lopa_sis?.target_frequency_per_year} onChange={v=>set(["lopa_sis","target_frequency_per_year"],v)}/><Text label="Frequency data basis" area value={p.lopa_sis?.frequency_data_basis} onChange={v=>set(["lopa_sis","frequency_data_basis"],v)}/><Text label="Risk criteria basis" area value={p.lopa_sis?.risk_criteria_basis} onChange={v=>set(["lopa_sis","risk_criteria_basis"],v)}/>
      <h4>Enabling conditions</h4><button type="button" onClick={()=>addLopaRow("enabling_conditions",{row_id:crypto.randomUUID(),name:"New enabling condition",probability_or_pfd:1,enabled:true})}>Add enabling condition</button>
      <h4>Protection layers</h4><button type="button" onClick={()=>addLopaRow("protection_layers",{row_id:crypto.randomUUID(),name:"New IPL",probability_or_pfd:0.1,independence_confirmed:false,independence_basis:"",enabled:true})}>Add protection layer</button>
      {(p.lopa_sis?.protection_layers??[]).map((r:any,i:number)=><div className="psmcl-row" key={r.row_id}><Text label="IPL name" value={r.name} onChange={v=>{const rows=structuredClone(p.lopa_sis.protection_layers);rows[i].name=v;set(["lopa_sis","protection_layers"],rows)}}/><Num label="PFD" value={r.probability_or_pfd} onChange={v=>{const rows=structuredClone(p.lopa_sis.protection_layers);rows[i].probability_or_pfd=v;set(["lopa_sis","protection_layers"],rows)}}/><label><input type="checkbox" checked={!!r.independence_confirmed} onChange={e=>{const rows=structuredClone(p.lopa_sis.protection_layers);rows[i].independence_confirmed=e.target.checked;set(["lopa_sis","protection_layers"],rows)}}/>Independence confirmed</label><Text label="Independence basis" value={r.independence_basis} onChange={v=>{const rows=structuredClone(p.lopa_sis.protection_layers);rows[i].independence_basis=v;set(["lopa_sis","protection_layers"],rows)}}/></div>)}
    </section>}

    {mode === "weibull" && <section><h3>3. Weibull reliability inputs</h3><Text label="Population/data basis" area value={p.weibull?.population_basis} onChange={v=>set(["weibull","population_basis"],v)}/><Num label="Mission time" value={p.weibull?.mission_time} onChange={v=>set(["weibull","mission_time"],v)}/><button type="button" onClick={addObservation}>Add observation</button>
      <table><thead><tr><th>Time</th><th>Failure observed?</th><th>Weight</th></tr></thead><tbody>{(p.weibull?.observations??[]).map((r:any,i:number)=><tr key={r.observation_id??i}><td><input type="number" value={r.time_value} onChange={e=>{const rows=structuredClone(p.weibull.observations);rows[i].time_value=Number(e.target.value);set(["weibull","observations"],rows)}}/></td><td><input type="checkbox" checked={!!r.event_observed} onChange={e=>{const rows=structuredClone(p.weibull.observations);rows[i].event_observed=e.target.checked;set(["weibull","observations"],rows)}}/></td><td><input type="number" value={r.frequency_weight??1} onChange={e=>{const rows=structuredClone(p.weibull.observations);rows[i].frequency_weight=Number(e.target.value);set(["weibull","observations"],rows)}}/></td></tr>)}</tbody></table>
    </section>}

    <section><h3>4. Uncertainty and sensitivity</h3><label><input type="checkbox" checked={!!u.enabled} onChange={e=>set(["uncertainty","enabled"],e.target.checked)}/>Enable uncertainty propagation</label>{u.enabled && <><select value={u.sampling_method??"latin_hypercube"} onChange={e=>set(["uncertainty","sampling_method"],e.target.value)}><option value="latin_hypercube">Latin hypercube</option><option value="pseudo_random">Pseudo-random</option><option value="sobol_sensitivity">Sobol sensitivity (optional feature)</option></select><Num label="Sample count" unit="evaluations" value={u.sample_count??5000} onChange={v=>set(["uncertainty","sample_count"],v)}/><Num label="Random seed" value={u.random_seed??12345} onChange={v=>set(["uncertainty","random_seed"],v)}/><button type="button" onClick={addUncertain}>Add uncertain input</button><p>Planned deterministic model evaluations: {u.sample_count??5000} (+1 nominal). Sobol actual count must be supplied by the backend when enabled.</p></>}</section>

    <section><h3>5. Governance</h3><label><input type="checkbox" checked={!!p.governance?.development_status_ack} onChange={e=>set(["governance","development_status_ack"],e.target.checked)}/>I acknowledge the development-status limitation.</label>{errors.length>0 && <div className="psmcl-errors"><strong>Validation</strong><ul>{errors.map((e,i)=><li key={i}>{e.message}</li>)}</ul></div>}<p>The portal Save and Save + Run buttons below this form will save these inputs into the case record and run the local backend calculation.</p></section>
  </div>;
}

export function ProcessSafetyMonteCarloLabSavedInputs({ values }: { values: Record<string, any> }) {
  const project = values.project ?? {};
  const basis = values.basis ?? {};
  return (
    <div className="field-grid">
      <div className="readout-card"><span>Calculation type</span><strong>{String(values.calculation_type ?? "-")}</strong></div>
      <div className="readout-card"><span>Project</span><strong>{String(project.project_name ?? "-")}</strong></div>
      <div className="readout-card"><span>Case</span><strong>{String(project.case_name ?? "-")}</strong></div>
      <div className="readout-card"><span>Uncertainty enabled</span><strong>{String(values.uncertainty?.enabled ?? false)}</strong></div>
      <div className="readout-card"><span>Basis notes</span><strong>{String(basis.basis_notes ?? "-")}</strong></div>
      <div className="readout-card"><span>Development acknowledgement</span><strong>{String(values.governance?.development_status_ack ?? false)}</strong></div>
    </div>
  );
}
