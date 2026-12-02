/**
 * Downloadable input guide for the QRA AI Material Assistant (Integrated
 * QRA programme, Phase 6 -- docs/consequence/INTEGRATED_QRA_PROGRAMME.md).
 *
 * This is documentation, not a system prompt sent to the model -- it is
 * written for the *human* engineer describing a material, so they know
 * what detail actually lets the assistant populate a field with
 * confidence versus leave it blank and ask a question. It mirrors
 * QRA_MATERIAL_INPUT_ASSISTANT_SYSTEM_RULES in qraAiPrompts.ts field for
 * field, so what this guide promises is exactly what the assistant will
 * actually do -- it is not aspirational copy.
 */
export const QRA_MATERIAL_ASSISTANT_INPUT_GUIDE = `# QRA AI Material Assistant — Input Guide

## What this is

This is a reference for writing a plain-language material description
that gets the most out of the QRA AI Material Assistant. It is not
required reading before you use the assistant — you can type one line
and it will still respond — but the more of the detail below you
include, the more fields it can confidently propose instead of leaving
blank or asking you a follow-up question.

## What the assistant actually does

1. You type a plain-language description of a hazardous material in the
   text box under "Materials and Inventories".
2. You click "Ask assistant". The description is sent to an AI model,
   which returns one or more proposed material records.
3. Every proposal is shown to you as a review card — name, hazard class,
   phase, and the AI's stated reasoning — with **Accept** and **Reject**
   buttons.
4. Nothing is written into your project until you click **Accept** on
   that specific proposal. Rejected or ignored proposals simply
   disappear when you navigate away — they were never saved anywhere.
5. When you accept a proposal, it becomes a new row in the Materials
   table, with an audit note automatically appended recording that it
   was AI-drafted, who accepted it, when, and the AI's stated rationale.
6. You can still edit any field by hand after accepting, exactly like a
   manually-entered material.

## The fields it can propose, and what to tell it

| Field | What it means | What to include in your description |
|---|---|---|
| **Name** | A short label for this material record in your project | Give it a name if you have one in mind (e.g. "Separator gas", "Diesel fuel — storage tank"). If you don't, the assistant will propose one from context. |
| **Representative substance** | The specific chemical this record represents | Name the actual substance if you know it (e.g. "methane", "propane", "diesel", "hydrogen sulfide"). A named, common substance is what lets the assistant propose accurate physical properties below — see "What it will never guess." |
| **Phase** | gas / liquid / two_phase | State the phase directly if it isn't obvious ("stored as a pressurised liquid", "vapour at ambient conditions", "flashing two-phase release"). |
| **Hazard class** | flammable_gas / flammable_liquid / toxic_gas / toxic_liquid / combustion_product | Usually inferred from the substance and phase, but state it explicitly if the material is toxic rather than (or as well as) flammable — e.g. "sour gas containing H2S" should be called out explicitly. |
| **Molecular weight (g/mol)** | Used in vapour/gas physical-property calculations | Only proposed for a **named, common substance** (methane, propane, H2S, etc. have well-known values). For an unnamed mixture ("process gas", "light hydrocarbon stream"), state the actual composition if you want this populated — otherwise it will be left blank and flagged as a question. |
| **k (ratio of specific heats)** | Gas-phase thermodynamic property used in release-rate calculations | Same rule as molecular weight — only for a named substance with a well-known value, or state it directly if you know your project's value. |
| **Gas constant (J/kg·K)** | Gas-phase thermodynamic property | Same rule as above. |
| **Liquid density (kg/m³)** | Used for liquid release/pool-formation calculations | Only proposed for a named liquid with a well-known density, or state the actual density/specific gravity if you have it (e.g. "diesel, SG ~0.83"). |
| **Lower heating value (MJ/kg)** | Combustion energy content, used in fire consequence modelling | Same rule — named substance, or state your own value/reference. |
| **Flammable endpoint (ppm)** | The concentration threshold used for flammable dispersion screening | Usually a standard value for the substance (e.g. LFL-based) — state your project's required endpoint if it differs from a typical default. |
| **Toxic endpoint (ppm)** | The concentration threshold used for toxic dispersion screening | Only relevant for a toxic material — state the actual reference value/basis if you have one (e.g. "IDLH from NIOSH"). |
| **Notes** | Free-text context | Anything else worth recording — source of the data, project-specific basis, caveats. |

## What it will never guess

The assistant is deliberately conservative, by design, not by accident:

- It will **never invent** a numeric property (molecular weight, density,
  heating value, endpoint concentration) for a material it cannot
  identify as a specific, well-known substance. A vague description like
  "hydrocarbon gas" or "process fluid" with no composition will get you
  a material record with the phase/hazard class filled in and the
  numeric properties left blank, plus a question asking you to supply
  them or state the actual composition.
- It will **never claim** a proposed value came from a controlled
  database or a real calculation. Every proposal is always marked
  unconfirmed, regardless of how confident the wording sounds — you are
  always the one who confirms it by clicking Accept.
- It will **never propose** the composition breakdown (the individual
  component/mole-fraction lines) — that field is out of scope for this
  assistant and must be entered manually after accepting a proposal.
- It will **never propose** systems, inventories, event-tree branches,
  scenarios, or weather/population data in response to a material
  description — this assistant only drafts material records. (A
  separate "AI Project Assistant" exists for a broader first draft of
  the rest of the project, with its own, stricter rules — it also never
  invents event-tree probabilities or leak-frequency data.)

## Example descriptions

**Vague (will get you mostly blanks and questions):**
> "Flammable gas in the process system."

**Better (gets you phase, hazard class, and a name, but not physical
properties, because the substance still isn't identified):**
> "Natural gas feed to the separator, mostly methane, flammable gas
> hazard."

**Detailed (gets you a fully-populated proposal, because the substance
and composition are stated):**
> "Methane-rich natural gas feed at the inlet separator: approximately
> 90% methane, 6% ethane, 2% CO2, 2% nitrogen by mole fraction. Gas
> phase at operating conditions. Flammable gas hazard — use the standard
> LFL-based screening endpoint."

**A liquid material with a named substance and a stated density:**
> "Diesel fuel in the day tank. Liquid phase, flammable liquid hazard.
> Approximate density 830 kg/m³ (SG 0.83). Use the standard diesel lower
> heating value."

**A toxic material where the endpoint basis matters:**
> "Produced water stream containing dissolved H2S, toxic gas hazard once
> flashed. Use the IDLH-based toxic endpoint for H2S."

## After you accept a proposal

- The material appears in the Materials table exactly like a manually
  entered one — you can edit any field, including ones the assistant
  left blank.
- You must still fill in the **composition lines** by hand (component,
  molecular weight, mole fraction) — the assistant does not propose
  these.
- The material's **notes** field will carry a short audit trail: that it
  was AI-drafted, who accepted it and when, and the AI's stated
  rationale for the values it proposed. This is there so a reviewer can
  always see where a value came from later — it is not meant to be
  deleted, but you are free to edit it.
- Nothing about this material is "approved" or "validated" just because
  the assistant proposed it and you accepted it into the project — the
  same engineering review your project already requires for any input
  data still applies.

## Where this fits in the bigger picture

This assistant is one part of this programme's ChatGPT Input Assistant
work (Integrated QRA programme Phase 6). It deliberately does not (yet)
read uploaded datasheets/PDFs, detect conflicts between multiple
sources, or draft event-tree/frequency data — those remain real,
separately-scoped future work. What exists today is exactly what this
guide describes: a plain-language-to-material-record drafting tool, with
mandatory human review before anything reaches your project.
`;
