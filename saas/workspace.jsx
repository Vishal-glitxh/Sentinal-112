import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import recording from './assets/kannada-call.m4a';
import replay from './assets/kannada-replay.json';
import './workspace.css';

const paths={
 shield:'M12 2 21 6v6c0 5-5 8-9 10-4-2-9-5-9-10V6l9-4Zm-6 10h3l2-4 2 8 2-4h3',
 queue:'M4 6h16v12H4z M4 13h4l2 2h4l2-2h4',
 intake:'M8 3h8v18H8z M11 17h2',
 audit:'M5 3h14v18H5z M8 8h8 M8 12h8 M8 16h5',
 team:'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm0 3c-3 0-5 2-5 5h10c0-3-2-5-5-5Zm8-9a3 3 0 0 1 0 6m0 3c3 0 5 2 5 5h-5',
 plus:'M12 5v14M5 12h14', search:'M15 15l5 5 M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
 arrow:'m10 6 6 6-6 6', logout:'M11 4H4v16h7m3-12 4 4-4 4m-6-4h10', wave:'M2 12h4l2-6 4 13 3-10 2 3h5',
};
function Icon({name,size=19}) {return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>;}
function Brand(){return <div className="brand"><span><Icon name="shield" size={23}/></span><div><strong>Sentinel112</strong><small>Operations workspace</small></div></div>;}
const clock=value=>new Intl.DateTimeFormat(undefined,{hour:'numeric',minute:'2-digit'}).format(new Date(value));
const formatId=number=>'INC-'+String(number).padStart(5,'0');
const blank={title:'',transcript:'',translation:'',location:'',language:'English',source:'Operator entry',dropped:false};
const empty={revision:-1,cases:[],audit:[]};
const rank={'Immediate':0,'Priority review':1,'Needs review':2};
function Priority({value}){return <span className={'priority priority-'+rank[value]}><i/>{value}</span>;}
function previewPriority(text){
 const negated=/\b(?:no(?: sign of)?|not(?: an?| reporting an?)?|without(?: an?)?)\s+$/i;
 const stated=pattern=>[...text.matchAll(pattern)].some(match=>!negated.test(text.slice(Math.max(0,match.index-32),match.index)));
 if(stated(/\b(unconscious|not breathing|heavy bleeding|cardiac arrest|fire|explosion|trapped|stabbing|shooting|assault|weapon)\b/gi))return 'Immediate';
 return stated(/\b(smoke|accident|collision|crash|injur\w*)\b/gi)?'Priority review':'Needs review';
}
async function api(path,data){
 const response=await fetch('/api/'+path,data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
 if(!response.ok){
  const problem=await response.json().catch(()=>({}));
  throw new Error(typeof problem.detail==='string'?problem.detail:'Check the entered details and try again.');
 }
 return response.json();
}
function Auth({onReady,error,setError}){
 const [mode,setMode]=useState('login'), [busy,setBusy]=useState(false);
 async function enter(path,data){
  setBusy(true);setError('');
  try{await api(path,data);await onReady();}catch(err){setError(err.message);}finally{setBusy(false);}
 }
 return <main className="entry">
  <section className="entry-brand">
   <Brand/>
   <div><div className="entry-symbol"><Icon name="wave" size={34}/></div><h1>Every call.<br/>A clear next step.</h1><p>Review evidence, coordinate your operators, and keep a record of each decision.</p></div>
   <footer>Sentinel112 · Team ImpactX</footer>
  </section>
  <section className="entry-form">
   <div>
    <h2>{mode==='login'?'Sign in':mode==='join'?'Join a workspace':'Create a workspace'}</h2>
    <p>{mode==='login'?'Enter your operator credentials.':'Set up your operator account.'}</p>
    {error&&<p className="error" role="alert">{error}</p>}
    <form onSubmit={event=>{event.preventDefault();const data=Object.fromEntries(new FormData(event.currentTarget));enter(mode==='login'?'login':'register',data);}}>
     {mode!=='login'&&<label>Full name<input name="name" required minLength={2} maxLength={80} autoComplete="name"/></label>}
     {mode==='register'&&<label>Workspace name<input name="workspace" required minLength={2} maxLength={80}/></label>}
     {mode==='join'&&<label>Invitation code<input name="invite" required autoComplete="off"/></label>}
     <label>Email<input name="email" type="email" required autoComplete="email"/></label>
     <label>Password<input name="password" type="password" required minLength={12} maxLength={128} autoComplete={mode==='login'?'current-password':'new-password'}/></label>
     {mode!=='login'&&<small>Use at least 12 characters.</small>}
     <button className="primary" disabled={busy}>{busy?'Please wait…':mode==='login'?'Sign in':mode==='join'?'Join workspace':'Create workspace'}</button>
    </form>
    <div className="entry-links">
    {mode!=='login'&&<button onClick={()=>{setMode('login');setError('');}}>Back to sign in</button>}
    {mode!=='register'&&<button onClick={()=>{setMode('register');setError('');}}>Create workspace</button>}
    {mode!=='join'&&<button onClick={()=>{setMode('join');setError('');}}>Use an invitation</button>}
    </div>
    <button className="trial" disabled={busy} onClick={()=>enter('training',{})}>Open training workspace <Icon name="arrow" size={16}/></button>
   </div>
  </section>
 </main>;
}
function Intake({onSave,hidden,operatorId}){
 const key='sentinel-saas-intake-'+operatorId;
 const [draft,setDraft]=useState(()=>{try{return JSON.parse(sessionStorage.getItem(key))||blank;}catch{return blank;}}), [active,setActive]=useState(''), [message,setMessage]=useState(''), [busy,setBusy]=useState(false);
 const timeout=useRef([]), media=useRef(null), recognition=useRef(null);
 const [audioLanguage,setAudioLanguage]=useState('');
 useEffect(()=>{try{sessionStorage.setItem(key,JSON.stringify(draft));}catch{}},[key,draft]);
 function stop(){
  timeout.current.forEach(clearTimeout);timeout.current=[];
  media.current?.pause();media.current=null;
  const current=recognition.current;recognition.current=null;current?.abort();
 }
 useEffect(()=>stop,[]);
 function end(dropped){
  stop();setActive('');setDraft(data=>({...data,dropped}));setMessage(dropped?'Connection dropped. Review the retained transcript before creating the case.':'Capture ended. Review the transcript before creating the case.');
 }
 function simulate(){
  stop();setDraft({...blank,title:'Road traffic collision',language:'Kannada',source:'Recorded scenario'});setActive('Replay in progress');setMessage('');
  const audio=new Audio(recording);media.current=audio;
  audio.play().catch(()=>{if(media.current===audio)setMessage('Audio could not play. Timed captions are still available.');});
  replay.cues.forEach(cue=>timeout.current.push(setTimeout(()=>setDraft(data=>({...data,transcript:[data.transcript,cue.source].filter(Boolean).join('\n'),translation:[data.translation,cue.english].filter(Boolean).join('\n'),location:'Main road, exact location unconfirmed'})),cue.at)));
  timeout.current.push(setTimeout(()=>end(true),replay.end));
 }
 const Speech=window.SpeechRecognition||window.webkitSpeechRecognition;
 function microphone(){
  stop();setMessage('');
  try{
   const instance=new Speech();recognition.current=instance;instance.lang='en-IN';instance.continuous=true;instance.interimResults=true;
   instance.onresult=event=>{if(recognition.current===instance)setDraft(data=>({...data,transcript:Array.from(event.results).map(result=>result[0].transcript).join(' ').slice(0,30000)}));};
   instance.onend=()=>{if(recognition.current===instance)end(false);};
   instance.onerror=()=>{if(recognition.current===instance){end(false);setMessage('Microphone capture stopped. Continue by typing the transcript.');}};
   instance.start();setDraft({...blank,source:'Microphone'});setActive('Microphone active');
  }catch{stop();setMessage('Microphone capture could not start. Enter the transcript manually.');}
 }
 async function upload(event){
  const file=event.target.files[0];event.target.value='';
  if(!file)return;
  const body=new FormData();body.append('file',file);if(audioLanguage)body.append('language',audioLanguage);
  setBusy(true);setMessage('Transcribing audio. The first request may download the model.');
  try{
   const response=await fetch('/api/transcribe',{method:'POST',body});
   const result=await response.json();
   if(!response.ok)throw new Error(typeof result.detail==='string'?result.detail:'The audio could not be transcribed.');
   setDraft(data=>({...data,source:'Uploaded audio', language:({en:'English',kn:'Kannada',hi:'Hindi',mr:'Marathi'})[result.language]||'Other',
    transcript:result.transcript,translation:result.translation}));
   setMessage('Review the generated transcript and translation before creating the case.');
  }catch(error){setMessage(error.message);}
  finally{setBusy(false);}
 }
 function set(field){return event=>{const value=event.target.type==='checkbox'?event.target.checked:event.target.value;setDraft(data=>({...data,[field]:value,...(field==='language'&&value!==data.language?{translation:''}:{})}));};}
 async function save(event){
  event.preventDefault();setBusy(true);setMessage('');
  const client_id=draft.client_id||crypto.randomUUID();
  setDraft(data=>({...data,client_id}));
  try {await onSave({...draft,client_id});setDraft(blank);}catch(err){setMessage(err.message);}finally{setBusy(false);}
 }
 return <section hidden={hidden} className="intake-grid">
  <form className="panel intake-form" onSubmit={save}>
   <header className="panel-head"><h2>Call record</h2>{active&&<span className="active" role="status">{active}</span>}</header>
   <div className="form-body">
    <div className="row buttons">{active?<><button type="button" onClick={()=>end(false)}>End capture</button><button type="button" onClick={()=>end(true)}>Mark as dropped</button></>:<><button type="button" onClick={simulate} disabled={busy}>Play Kannada recording</button>{Speech&&<button type="button" onClick={microphone} disabled={busy}>Start English microphone</button>}</>}</div>
    {!active&&<details className="audio-form"><summary>Transcribe an audio file</summary><div className="fields"><label>Audio language<select value={audioLanguage} onChange={event=>setAudioLanguage(event.target.value)} disabled={busy}><option value="">Auto-detect</option><option value="en">English</option><option value="kn">Kannada</option><option value="hi">Hindi</option><option value="mr">Marathi</option></select></label><label>Audio recording<input type="file" accept=".wav,.mp3,.m4a,.ogg,.webm,.flac" disabled={busy} onChange={upload}/></label></div></details>}
    {message&&<p className="notice" role="status">{message}</p>}
    <label>Case title<input value={draft.title} onChange={set('title')} required minLength={2} maxLength={100} placeholder="e.g. Road traffic collision"/></label>
    <div className="fields"><label>Language<select value={draft.language} onChange={set('language')} disabled={Boolean(active)}>{['English','Kannada','Hindi','Marathi','Other'].map(value=><option key={value}>{value}</option>)}</select></label><label>Reported location<input value={draft.location} onChange={set('location')} maxLength={150} placeholder="Landmark or address"/></label></div>
    <label>Original transcript<textarea value={draft.transcript} onChange={set('transcript')} readOnly={Boolean(active)} rows={5} maxLength={30000} placeholder="Capture or enter what the caller said."/></label>
    {draft.language!=='English'&&<label>{draft.source==='Recorded scenario'?'English captions (scripted)':'Reviewed English translation'}<textarea value={draft.translation} onChange={set('translation')} readOnly={Boolean(active)} rows={4} maxLength={30000}/></label>}
    <label className="checkbox"><input type="checkbox" checked={draft.dropped} disabled={Boolean(active)} onChange={set('dropped')}/> Connection dropped before verification</label>
    <button className="primary" disabled={busy||Boolean(active)}>{busy?'Creating…':'Create case'}</button>
   </div>
  </form>
  <aside className="panel intake-guide"><h2>Assessment preview</h2><Priority value={previewPriority(draft.language==='English'?draft.transcript:draft.translation)}/><p>Verify the transcript, location and suggested urgency before recording an operator decision.</p><dl><dt>Location</dt><dd>{draft.location||'Still to verify'}</dd><dt>Connection</dt><dd>{draft.dropped?'Dropped':'No disconnect recorded'}</dd><dt>Source</dt><dd>{draft.source}</dd></dl></aside>
 </section>;
}
function CaseDetail({incident,audit,onDecision,onAssign,operator,members,loadMembers}){
 const [note,setNote]=useState(''),[action,setAction]=useState('Callback requested'),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const events=audit.filter(item=>item.subject===incident.id);
 const [target,setTarget]=useState(null),[assigning,setAssigning]=useState(false),[assignmentError,setAssignmentError]=useState('');
 const available=incident.state!=='Closed';
 const canManage=operator.role==='Owner'||incident.assignee===operator.id;
 const canDecide=!incident.assignee||canManage;
 async function assign(assignee){
  setAssigning(true);setAssignmentError('');
  try{await onAssign(incident.id,{assignee,expected:incident.assignee});setTarget(null);}
  catch(err){setAssignmentError(err.message);}
  finally{setAssigning(false);}
 }
 async function submit(event){
  event.preventDefault();setBusy(true);setError('');
  try{await onDecision(incident.id,{action,note});setNote('');}catch(err){setError(err.message);}finally{setBusy(false);}
 }
 return <section className="panel detail" aria-label="Selected case">
  <header className="panel-head case-title"><div><code>{formatId(incident.number)}</code><h2>{incident.title}</h2></div><Priority value={incident.priority}/></header>
  <div className="detail-body">
   <dl className="case-meta"><div><dt>Connection</dt><dd>{incident.dropped?'Dropped':'No disconnect recorded'}</dd></div><div><dt>Reported location</dt><dd>{incident.location||'Unverified'}</dd></div><div><dt>Status</dt><dd>{incident.state}</dd></div><div><dt>Assignee</dt><dd>{incident.assignee_name||'Unassigned'}</dd></div></dl>
   {available&&(!incident.assignee||canManage)&&<div className="assignment">
    {!incident.assignee&&<button disabled={assigning} onClick={()=>assign(operator.id)}>Claim case</button>}
    {canManage&&<details onToggle={event=>{if(event.currentTarget.open)loadMembers();}}>
     <summary>{incident.assignee?'Hand off or unassign':'Assign to an operator'}</summary>
     <form onSubmit={event=>{event.preventDefault();if(target!==null)assign(target||null);}}>
      <label>New assignee<select value={target??'choose'} onChange={event=>setTarget(event.target.value)} disabled={assigning}>
       <option value="choose" disabled>Select an operator</option>
       {incident.assignee&&<option value="">Unassigned</option>}
       {members.filter(member=>member.id!==incident.assignee).map(member=><option key={member.id} value={member.id}>{member.name}</option>)}
      </select></label>
      <button disabled={assigning||target===null}>Save assignment</button>
     </form>
    </details>}
   </div>}
   {assignmentError&&<p className="error decision-locked" role="alert">{assignmentError}</p>}
   <section className="case-section"><h3>Caller transcript</h3><blockquote>{incident.transcript||'No speech captured.'}</blockquote>{incident.translation&&<><h3>English translation</h3><blockquote>{incident.translation}</blockquote></>}</section>
   <section className="case-section"><h3>Assessment evidence</h3>{incident.evidence.length?<ul className="evidence">{incident.evidence.map(item=><li key={item.label}><Icon name="wave" size={16}/><span><strong>{item.label}</strong> “{item.quote}”</span></li>)}</ul>:<p>Insufficient evidence to establish urgency. Verify with the caller.</p>}</section>
   {incident.dropped&&<div className="follow"><strong>Follow-up</strong><p>Review callback options and confirm the exact location.</p></div>}
   {available&&!canDecide&&<p className="notice decision-locked">This case is assigned to {incident.assignee_name}. The assignee or a workspace owner can record a decision.</p>}
   {available&&canDecide&&<form className="decision" onSubmit={submit}><h3>Operator decision</h3>{error&&<p className="error" role="alert">{error}</p>}<label>Action<select value={action} onChange={event=>setAction(event.target.value)}>{['Callback requested','Simulated dispatch authorised','Review closed'].map(value=><option key={value}>{value}</option>)}</select></label><label>Decision note<textarea rows={2} required minLength={3} maxLength={1000} value={note} onChange={event=>setNote(event.target.value)} placeholder="Document the reason for this action."/></label><button className="primary" disabled={busy}>Record decision</button></form>}
   <section className="case-section"><h3>Activity</h3><ol className="history">{events.map(event=><li key={event.id}><strong>{event.action}</strong><small>{event.actor} · {clock(event.created)}</small>{event.note&&<p>{event.note}</p>}</li>)}</ol></section>
  </div>
 </section>;
}
const nav=[['Queue','queue'],['Intake','intake'],['Audit trail','audit'],['Team','team']];
function Workspace({operator,onLogout}){
 const [data,setData]=useState(empty),[view,setView]=useState('Queue'),[filter,setFilter]=useState('Active'),[query,setQuery]=useState(''),[selected,setSelected]=useState(null),[online,setOnline]=useState(false),[loaded,setLoaded]=useState(false),[error,setError]=useState(''),[members,setMembers]=useState([]),[invite,setInvite]=useState('');
 function receive(next){setData(current=>next.revision>=current.revision?next:current);setLoaded(true);}
 async function refresh(){receive(await api('workspace'));}
 useEffect(()=>{
  let connection,retry,stopped=false;
  refresh().catch(err=>{if(!stopped)setError(err.message);});
  function connect(){
   const url=new URL('/api/live',location.href);url.protocol=location.protocol==='https:'?'wss:':'ws:';
   connection=new WebSocket(url);
   connection.onmessage=event=>{if(!stopped){receive(JSON.parse(event.data));setOnline(true);setError('');}};
   connection.onclose=event=>{if(!stopped){setOnline(false);if(event.code===1008)onLogout();else retry=setTimeout(connect,1500);}};
  }
  connect();
  return ()=>{stopped=true;clearTimeout(retry);connection?.close();};
 },[]);
 function loadMembers(){api('team').then(setMembers).catch(err=>setError(err.message));}
 useEffect(()=>{if(view==='Team')loadMembers();},[view]);
 const active=data.cases.filter(item=>item.state!=='Closed');
 const search=query.trim().toLowerCase();
 const matching=filter==='All'?data.cases:filter==='Closed'?data.cases.filter(item=>item.state==='Closed')
  :active.filter(item=>filter==='Active'||(filter==='Mine'?item.assignee===operator.id:!item.assignee));
 const filtered=matching.filter(item=>[item.title,item.location,item.assignee_name,formatId(item.number)].join(' ').toLowerCase().includes(search))
  .sort((a,b)=>rank[a.priority]-rank[b.priority]);
 const incident=filtered.find(item=>item.id===selected)||filtered[0];
 function navigate(next){setError('');setView(next);}
 return <div className="shell">
  <aside className="sidebar"><Brand/><div className="workspace-name"><span>{operator.workspace_name.slice(0,2).toUpperCase()}</span><div><strong>{operator.workspace_name}</strong><small>Workspace</small></div></div>
   <nav aria-label="Workspace">{nav.map(([label,icon])=><button key={label} aria-current={view===label?'page':undefined} onClick={()=>navigate(label)}><Icon name={icon}/>{label}</button>)}</nav>
   <div className="profile"><div><strong>{operator.name}</strong><small>{operator.role}</small></div><button aria-label="Sign out" title="Sign out" onClick={async()=>{try{await api('logout',{});onLogout();}catch(err){setError(err.message);}}}><Icon name="logout"/></button></div>
  </aside>
  <main className="workspace">
   <div className="topline"><span>{operator.workspace_name} <Icon name="arrow" size={13}/> {view}</span><span className="connection"><i className={online?'on':''}/>{online?'Connected':'Connecting'}</span></div>
   <div className="page-heading"><div><h1>{{Queue:'Incident queue',Intake:'New intake','Audit trail':'Audit trail',Team:'Workspace team'}[view]}</h1><p>{{Queue:'Review incoming cases and record the next action.',Intake:'Capture the call, verify the transcript, and create a case.','Audit trail':'Review operator decisions across your workspace.',Team:'Manage access to the shared incident queue.'}[view]}</p></div>{view==='Queue'&&<button className="primary" onClick={()=>navigate('Intake')}><Icon name="plus" size={17}/> New intake</button>}</div>
   {error&&<p className="error" role="alert">{error}</p>}
   {view==='Queue'&&<>
    <div className="metrics"><div><span>Active cases</span><strong>{active.length}</strong></div><div><span>Immediate</span><strong className="critical">{active.filter(item=>item.priority==='Immediate').length}</strong></div><div><span>Callback pending</span><strong>{active.filter(item=>item.state==='Callback pending').length}</strong></div><div><span>Closed</span><strong>{data.cases.length-active.length}</strong></div></div>
    <div className="desk">
     <section className="panel case-list" aria-label="Cases"><header className="panel-head"><h2>Cases</h2><select aria-label="Filter cases" value={filter} onChange={e=>setFilter(e.target.value)}>{['Active','Mine','Unassigned','Closed','All'].map(x=><option key={x}>{x}</option>)}</select></header>
      <div className="search"><Icon name="search" size={17}/><input aria-label="Search cases" placeholder="Search cases" value={query} onChange={e=>setQuery(e.target.value)}/></div>
      {!filtered.length?<p className="empty">{loaded?'No cases match this view.':'Loading cases…'}</p>:filtered.map(item=><button key={item.id} className="case-row" aria-pressed={item.id===incident?.id} onClick={()=>setSelected(item.id)}><span className="case-row-meta"><code>{formatId(item.number)}</code><time>{clock(item.created)}</time></span><strong>{item.title}</strong><span className="case-row-meta"><Priority value={item.priority}/><small>{item.state} · {item.assignee_name||'Unassigned'}</small></span></button>)}
     </section>
     {incident?<CaseDetail key={incident.id} incident={incident} audit={data.audit} operator={operator} members={members} loadMembers={loadMembers}
      onAssign={async(id,payload)=>{try{await api('cases/'+id+'/assignment',payload);}finally{refresh().catch(err=>setError(err.message));}}} onDecision={async(id,payload)=>{await api('cases/'+id+'/actions',payload);refresh().catch(err=>setError(err.message));}}/>:<section className="panel empty">Select a case to review its transcript and operator decisions.</section>}
    </div>
   </>}
   <Intake operatorId={operator.id} hidden={view!=='Intake'} onSave={async payload=>{const result=await api('cases',payload);setSelected(result.id);setFilter('Active');setQuery('');navigate('Queue');refresh().catch(err=>setError(err.message));}}/>
   {view==='Audit trail'&&<section className="panel table-panel" tabIndex={0} aria-label="Audit entries">{data.audit.length?<table><thead><tr>{['Case','Action','Operator','Note','Time'].map(label=><th key={label}>{label}</th>)}</tr></thead><tbody>{data.audit.map(item=><tr key={item.id}><td><code>{formatId(item.number)}</code></td><td>{item.action}</td><td>{item.actor}</td><td>{item.note||'—'}</td><td>{clock(item.created)}</td></tr>)}</tbody></table>:<p className="empty">No operator actions recorded.</p>}</section>}
   {view==='Team'&&<section className="panel team"><header className="panel-head"><h2>Members</h2>{operator.role==='Owner'&&<button className="primary" onClick={async()=>{try{setInvite((await api('invite',{})).code);}catch(err){setError(err.message);}}}>Create invitation</button>}</header>
    {invite&&<div className="invite"><label>One-time invitation code<input readOnly value={invite} onFocus={event=>event.target.select()}/></label><p>Share the code with an operator. It expires in 24 hours.</p></div>}
    <ul>{members.map(member=><li key={member.id}><strong>{member.name}</strong><span>{member.role}</span></li>)}</ul>
   </section>}
   <footer className="workspace-footer">Training environment · Dispatch decisions are simulated.</footer>
  </main>
 </div>;
}
function App(){
 const [operator,setOperator]=useState(undefined),[error,setError]=useState('');
 async function current(){setOperator((await api('session')).operator);}
 useEffect(()=>{current().catch(err=>{setError(err.message);setOperator(null);});},[]);
 if(operator===undefined)return <main className="loading" role="status">Opening Sentinel112…</main>;
 return operator?<Workspace key={operator.id} operator={operator} onLogout={()=>setOperator(null)}/>:<Auth onReady={current} error={error} setError={setError}/>;
}
createRoot(document.getElementById('root')).render(<App/>);
