import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getDashboard } from "./businessApi";
import { normalizeLevel, shouldRequireBusinessSetup } from "./businessRouting";
import WeeklyProgressReport from "./WeeklyProgressReport";
import "./BusinessStyles.css";

const metricLabels = [["open_commitments", "Open commitments"], ["commitments_completed_today", "Commitments completed"], ["sprints_completed_today", "Sprints today"], ["active_streaks", "Active streaks"]];
const display = (value) => Number.isFinite(Number(value)) ? Number(value).toLocaleString() : "—";

export default function BusinessDashboardPage({ user }) {
  const navigate = useNavigate(); const [data,setData]=useState(null); const [scope,setScope]=useState(null); const [loading,setLoading]=useState(true); const [error,setError]=useState("");
  const load = () => { setLoading(true); setError(""); getDashboard().then((d)=>{setData(d); setScope((current)=>current && (d.dashboards||[]).some(x=>x.scope_id===current)?current:d.dashboards?.[0]?.scope_id || null);}).catch(e=>setError(e.message)).finally(()=>setLoading(false)); };
  useEffect(load, []); // dashboard endpoint is deliberately the only source of metrics
  const dashboards = data?.dashboards || []; const selected = dashboards.find((d)=>d.scope_id===scope) || dashboards[0]; const level=normalizeLevel(data?.account?.account_level || user?.account_level); const isOwner = data?.viewer?.is_account_owner === true;
  if (loading) return <div className="business-page"><div className="business-wrap"><div className="business-card business-muted" aria-busy="true">Gathering the shared rhythm…</div></div></div>;
  return <div className="business-page"><div className="business-wrap">
    <header className="business-topbar"><div className="business-brand">ultra<span>dia</span></div><div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}>{isOwner && <Link to="/team" className="business-button secondary" data-testid="link-manage-members">Manage members and account</Link>}<button className="business-button secondary" onClick={()=>navigate("/app")} data-testid="button-business-workspace">My workspace</button></div></header>
    {shouldRequireBusinessSetup(user) && <div className="business-alert" style={{marginBottom:24}}>Your business setup is waiting. <button onClick={()=>navigate("/business/setup")} style={{fontWeight:700,textDecoration:"underline"}} data-testid="button-continue-setup">Continue setup</button></div>}
    <p className="business-eyebrow">{level || "Business"} dashboard</p><h1 className="business-title">{data?.account?.name || selected?.name || "Shared momentum"}</h1><p className="business-lede">A clear view of progress, without turning people into performance scores.</p>
    <AccountContext interview={data?.account?.interview || data?.interview} />
    <WeeklyProgressReport key={`${user?.team_id || ""}:${user?.user_id || ""}`} />
    {error && <div className="business-alert" role="alert" style={{marginTop:24}}>{error} <button onClick={load} style={{fontWeight:700,textDecoration:"underline"}} data-testid="button-retry-dashboard">Try again</button></div>}
    {!error && dashboards.length===0 && <div className="business-card business-muted" style={{marginTop:30}} data-testid="empty-business-dashboard"><strong>No shared scopes yet.</strong><p>Once your teams and groups are assigned, their aggregate rhythm will appear here.</p></div>}
    {!error && dashboards.length>0 && <><div className="business-switcher" role="tablist" aria-label="Dashboard scopes">{dashboards.map((d)=><button key={`${d.scope}-${d.scope_id}`} className={`business-scope ${selected?.scope_id===d.scope_id?"active":""}`} onClick={()=>setScope(d.scope_id)} role="tab" aria-selected={selected?.scope_id===d.scope_id} data-testid={`button-scope-${d.scope_id}`}>{d.name || d.scope}</button>)}</div>
      <DashboardScope selected={selected} />
    </>}
  </div></div>;
}

function AccountContext({ interview }) {
  if (!interview || (!interview.objective && !interview.daily_commitments && !interview.desired_results)) return null;
  return <section className="business-card" style={{padding:22,marginTop:28}} data-testid="account-context-card">
    <p className="business-eyebrow">Account context</p>
    <h2 style={{fontFamily:"var(--font-display,Georgia,serif)",fontSize:30,fontWeight:400,margin:"7px 0 18px"}}>What we are moving toward</h2>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(200px,1fr))",gap:20}}>
      {interview.objective && <div><strong>Objective</strong><p style={{color:"#766e65",lineHeight:1.55,whiteSpace:"pre-wrap"}} data-testid="dashboard-objective">{interview.objective}</p></div>}
      {interview.daily_commitments && <div><strong>Daily Commitments</strong><p style={{color:"#766e65",lineHeight:1.55,whiteSpace:"pre-wrap"}} data-testid="dashboard-daily-commitments">{interview.daily_commitments}</p></div>}
      {interview.desired_results && <div><strong>Desired Results</strong><p style={{color:"#766e65",lineHeight:1.55,whiteSpace:"pre-wrap"}} data-testid="dashboard-desired-results">{interview.desired_results}</p></div>}
    </div>
  </section>;
}

function DashboardScope({ selected }) {
  const source = selected || {};
  const metrics = source.aggregate || source;
  return <div className="business-card" style={{padding:20}} data-testid="business-dashboard-scope"><p className="business-eyebrow">{source.scope}</p><h2 style={{fontFamily:"var(--font-display,Georgia,serif)",fontSize:32,fontWeight:400,margin:"8px 0 4px"}}>{source.name}</h2><p className="business-help">{display(source.member_count)} members · aggregate view</p><div className="business-grid" style={{marginTop:22}}>{metricLabels.map(([key,label])=><div className="business-stat" key={key} data-testid={`metric-${key}`}><span className="business-eyebrow">{label}</span><strong>{display(metrics[key])}</strong></div>)}</div></div>;
}