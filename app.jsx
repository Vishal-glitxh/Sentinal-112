import React, {useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import scenarios from './scenarios.json';
import {assess, relatedCalls} from './assessment.mjs';
import LiveIntake from './LiveIntake.jsx';
import './style.css';

const KEY = 'sentinel112-impactx-v1';
const rank = {'Immediate':0,'Priority review':1,'Needs review':2};
const clock = time => new Date(time).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'});
const displayId = call => '#' + call.number;
function makeCall(data, number) {
  return {
    ...data, number, id: globalThis.crypto?.randomUUID?.() || String(Date.now()) + '-' + number,
    time: Date.now(), assessment: assess(data.translation || data.text, data.dropped), actions: [],
  };
}
function readCalls() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (Array.isArray(saved)) return saved;
  } catch {}
  return [makeCall(scenarios[0],11208),makeCall(scenarios[2],11209),makeCall(scenarios[3],11210)];
}
function Shield() {
  return <svg viewBox="0 0 32 34" fill="none" aria-hidden="true"><path d="M16 2 29 7v9c0 7-5 12-13 16C8 28 3 23 3 16V7L16 2Z"/><path d="M7 17h6l2-5 3 9 2-4h5"/></svg>;
}
function Priority({value}) {
  return <span className={'priority p'+rank[value]}>{value}</span>;
}
function App() {
  const [calls,setCalls] = useState(readCalls);
  const latestCalls = useRef(calls);
  const [selected,setSelected] = useState(() => calls[0]?.id);
  const [view,setView] = useState('Queue');
  const [filter,setFilter] = useState('Open');
  const [scenario,setScenario] = useState(0);
  const [custom,setCustom] = useState(false);
  const [transcript,setTranscript] = useState('');
  const [dropped,setDropped] = useState(false);
  const [notice,setNotice] = useState('');
  const [listening,setListening] = useState(false);
  const [note,setNote] = useState('');
  const [audioAvailable,setAudioAvailable] = useState(false);
  const [audioBusy,setAudioBusy] = useState(false);
  const [audioLanguage,setAudioLanguage] = useState('');
  const [audioDraft,setAudioDraft] = useState(null);
  const [mode,setMode] = useState(location.protocol === 'file:' ? 'offline' : 'loading');
  const [connected,setConnected] = useState(false);
  const [receivedQueue,setReceivedQueue] = useState(false);
  const revision = useRef(-1);
  function receiveQueue(state) {
    if (state.revision <= revision.current) return;
    revision.current = state.revision;
    latestCalls.current = state.calls;
    setCalls(state.calls);
    setReceivedQueue(true);
  }
  useEffect(() => {
    if (location.protocol === 'file:') return;
    fetch('/api/capabilities').then(response => {
      if (!response.ok) throw new Error('No local service available.');
      return response.json();
    }).then(result => {
      setAudioAvailable(result.audio === true);
      setMode(result.persistentQueue ? 'shared' : 'offline');
    }).catch(() => setMode('offline'));
  }, []);
  useEffect(() => {
    if (mode !== 'shared') return;
    let socket, retry, cancelled = false;
    const connect = () => {
      const url = new URL('/api/queue', location.href);
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      socket = new WebSocket(url);
      socket.onmessage = event => {
        receiveQueue(JSON.parse(event.data));
        setConnected(true);
      };
      socket.onclose = () => {
        if (cancelled) return;
        setConnected(false);
        retry = setTimeout(connect, 1500);
      };
    };
    connect();
    return () => {
      cancelled = true;
      clearTimeout(retry);
      socket?.close();
    };
  }, [mode]);

  async function sharedRequest(path, payload) {
    const response = await fetch(path, payload === undefined ? undefined : {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(typeof result.detail === 'string' ? result.detail : 'The shared queue rejected the request.');
    return result;
  }

  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  const open = calls.filter(call => call.actions.at(-1)?.type !== 'Review completed');
  const queue = (filter === 'All' ? calls : filter === 'Completed' ? calls.filter(call => !open.includes(call)) : open)
    .slice().sort((a,b) => rank[a.assessment.urgency] - rank[b.assessment.urgency] || b.time-a.time);
  const call = queue.find(item => item.id === selected) || queue[0];
  const audit = calls.flatMap(item => item.actions.map(action => ({...action, call:item}))).sort((a,b)=>b.time-a.time);
  const links = call ? relatedCalls(call, calls) : [];
  function save(next, message) {
    latestCalls.current = next;
    setCalls(next);
    try {
      localStorage.setItem(KEY,JSON.stringify(next));
      setNotice(message);
    } catch {
      setNotice(message + ' Browser storage is unavailable for this session.');
    }
  }
  async function add(data) {
    let id;
    if (mode === 'shared') {
      try {
        ({id} = await sharedRequest('/api/calls', data));
        setNotice(`Added call #${id}.`);
      } catch (error) {
        setNotice(error.message);
        return false;
      }
    } else {
      const current = latestCalls.current;
      const next = makeCall(data, current.reduce((highest,item)=>Math.max(highest,item.number),11207)+1);
      save([next,...current],`Added call ${displayId(next)}.`);
      id = next.id;
    }
    setSelected(id); setFilter('Open'); setView('Queue'); setNote('');
    return true;
  }
  async function record(type) {
    if (!call) return;
    const event = {type, note:note.trim(), time:Date.now()};
    const message = `${type} for ${displayId(call)}.`;
    if (mode === 'shared') {
      try {
        await sharedRequest(`/api/calls/${call.number}/actions`, event);
        setNotice(message);
      } catch (error) {
        setNotice(error.message);
        return;
      }
    } else {
      save(latestCalls.current.map(item => item.id === call.id ? {...item, actions:[...item.actions,event]} : item),message);
    }
    setNote(previous => previous.trim() === event.note ? '' : previous);
  }
  async function uploadAudio(event) {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = '';
    const form = new FormData();
    form.append('audio',file);
    if (audioLanguage) form.append('language',audioLanguage);
    setAudioBusy(true);
    setNotice('Transcribing audio. The first run may need to download the local model.');
    try {
      const response = await fetch('/api/transcribe',{method:'POST',body:form});
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Transcription failed.');
      setAudioDraft(data);
      setTranscript(data.language === 'en' ? data.original : data.translation);
      setNotice(data.language === 'en'
        ? 'Check the transcript against the audio before assessing this call.'
        : 'Check and edit the English translation before assessing this call.');
    } catch(error) {
      setNotice(error.message + ' You can enter a simulated transcript instead.');
    } finally {
      setAudioBusy(false);
    }
  }
  async function submitTranscript(event) {
    event.preventDefault();
    const reviewed = transcript.trim();
    const translated = audioDraft && audioDraft.language !== 'en';
    if (translated && audioDraft.original && !reviewed) {
      setNotice('Enter a reviewed English translation before assessing this call.');
      return;
    }
    const data = audioDraft
      ? {
        title:'Uploaded simulated call', language:audioDraft.language, dropped,
        text:translated ? audioDraft.original : reviewed,
        translation:translated ? reviewed : '',
        generatedTranslation:Boolean(translated && reviewed === audioDraft.translation),
      }
      : {title:'Custom simulated call',language:'English',text:reviewed,dropped};
    if (await add(data)) {
      setTranscript('');
      setDropped(false);
      setCustom(false);
      setAudioDraft(null);
    }
  }
  function listen() {
    try {
      const recognition = new Speech();
      recognition.lang = 'en-IN';
      recognition.onresult = event => setTranscript(previous => [previous,event.results[0][0].transcript].filter(Boolean).join(' '));
      recognition.onend = () => setListening(false);
      recognition.onerror = () => {setListening(false); setNotice('Microphone transcription unavailable. Enter a simulated transcript instead.');};
      recognition.start(); setListening(true);
    } catch {setNotice('Microphone could not start. Enter a simulated transcript instead.');}
  }
  if (mode === 'loading' || (mode === 'shared' && !receivedQueue)) {
    return <main><p role="status">{mode === 'loading' ? 'Loading Sentinel112…' : 'Connecting to the shared queue…'}</p></main>;
  }
  return <>
    <header className="top"><div className="top-inner">
      <div className="brand"><Shield/><div><strong>Sentinel112</strong><span>Team ImpactX</span></div></div>
      <nav aria-label="Workspace">{['Queue','Live intake','Audit log','Evaluation'].map(tab=><button key={tab} aria-current={view===tab?'page':undefined} onClick={()=>setView(tab)}>{tab}</button>)}</nav>
      <span className="simulation"><i/> Simulation</span>
    </div></header>
    <main>
      <div className="heading"><div><h1>{view==='Queue'?'Emergency call queue':view}</h1><p>{view==='Queue'?'Review call evidence and record the next operator action.':view==='Audit log'?(mode === 'shared' ? 'Operator actions stored in the shared audit log.' : 'Operator actions recorded in this browser.'):view==='Live intake'?'Capture a call and review the assessment before saving it.':'Rule-based assessment checked against eight predefined scenarios.'}</p></div>
        {view==='Queue' && <button className="primary" onClick={()=>{setCustom(!custom);setNotice('');}} aria-expanded={custom}>{custom?'Close input':'+ Custom call'}</button>}
      </div>
      <div className="notice" role="status">{mode === 'shared' && !connected ? 'Reconnecting to the shared queue. Updates may be delayed. ' : ''}{notice}</div>
      <LiveIntake hidden={view!=='Live intake'} onSave={add}/>
      {view==='Queue' && <>
        <div className="stats">{[['Open calls',open.length],['Immediate',open.filter(c=>c.assessment.urgency==='Immediate').length],['Needs review',open.filter(c=>c.assessment.urgency==='Needs review').length],['Completed',calls.length-open.length]].map(([label,total])=><div key={label}><span>{label}</span><strong>{total}</strong></div>)}</div>
        <section className="simbar" aria-label="Call simulator"><div><strong>Call simulator</strong><span>Load a fictional scenario to demonstrate triage.</span></div><select aria-label="Scenario" value={scenario} onChange={event=>setScenario(Number(event.target.value))}>{scenarios.map((s,i)=><option key={s.title} value={i}>{s.title}</option>)}</select><button className="primary" onClick={()=>add(scenarios[scenario])}>Run scenario</button></section>
        {custom && <form className="custom panel" onSubmit={submitTranscript}>{audioDraft&&<p className="translation"><strong>Original audio transcript</strong><br/>{audioDraft.original}</p>}<label htmlFor="transcript">{audioDraft?(audioDraft.language==='en'?'Review audio transcript':'Review English translation'):'Simulated English transcript'}</label><textarea id="transcript" value={transcript} onChange={event=>setTranscript(event.target.value)} maxLength={audioDraft?30000:6000} required={Boolean(audioDraft?.original && audioDraft.language!=='en')} placeholder="Leave blank to simulate a silent call."/><div className="flex"><label className="check"><input type="checkbox" checked={dropped} onChange={event=>setDropped(event.target.checked)}/> Connection dropped</label>{Speech&&!audioDraft&&<button type="button" disabled={listening} onClick={listen}>{listening?'Listening…':'Transcribe with microphone'}</button>}<button className="primary" disabled={audioBusy || listening}>Assess call</button></div>{audioAvailable&&<div className="audio-upload"><label htmlFor="audio-language">Audio language</label><select id="audio-language" value={audioLanguage} onChange={event=>setAudioLanguage(event.target.value)} disabled={audioBusy || listening}><option value="">Auto-detect</option><option value="kn">Kannada</option><option value="hi">Hindi</option><option value="mr">Marathi</option><option value="en">English</option></select><label htmlFor="audio">Or upload a synthetic or consented audio clip</label><input id="audio" type="file" accept=".wav,.mp3,.m4a,.ogg,.webm,.flac" onChange={uploadAudio} disabled={audioBusy || listening}/></div>}</form>}
        <div className="desk">
          <aside className="panel calls"><div className="panel-head"><h2>Calls</h2><select aria-label="Filter calls" value={filter} onChange={event=>{setFilter(event.target.value);setNote('');}}>{['Open','All','Completed'].map(item=><option key={item}>{item}</option>)}</select></div>
            {queue.length===0?<p className="empty">No {filter.toLowerCase()} calls.</p>:queue.map(item=><button className="call-row" key={item.id} aria-pressed={item.id===call?.id} onClick={()=>{setSelected(item.id);setNote('');}}><span className="row-meta"><span>{displayId(item)}</span><time>{clock(item.time)}</time></span><strong>{item.title}</strong><Priority value={item.assessment.urgency}/></button>)}
          </aside>
          <section className="panel detail" aria-label="Selected call">
          {call ? <>
            <div className="panel-head detail-head"><div><span className="meta">CALL {displayId(call)} · {call.language}</span><h2>{call.title}</h2></div><Priority value={call.assessment.urgency}/></div>
            <div className="detail-body">
              <h3>Call transcript</h3><blockquote>{call.text || 'No speech captured.'}</blockquote>
              {call.translation&&<p className="translation"><strong>{call.generatedTranslation ? 'Machine-generated English translation (operator reviewed)' : call.title === 'Uploaded simulated call' ? 'Operator-edited English translation' : 'Scripted English translation'}</strong><br/>{call.translation}</p>}
              <div className="details-grid"><div><span>Suggested service</span><strong>{call.assessment.service}</strong></div><div><span>Reported location</span><strong>{call.assessment.location||'Unavailable'}</strong><small>Verification required</small></div><div><span>Possible misuse</span><strong>{call.assessment.misuseCue?'Review indicated':'No cue detected'}</strong>{call.assessment.misuseCue&&<small>“{call.assessment.misuseCue}”</small>}</div></div>
              <h3>Assessment evidence</h3><ul className="evidence">{call.assessment.evidence.map(value=><li key={value}>{value}</li>)}</ul>
              {links.length>0&&<p className="related"><strong>Possible related calls</strong> {links.map(displayId).join(', ')} · Verify before linking.</p>}
              <div className="follow"><h3>Suggested follow-up</h3><p>{call.assessment.followUp}</p></div>
              {call.actions.length>0&&<p className="last"><strong>Last action</strong> {call.actions.at(-1).type} · {clock(call.actions.at(-1).time)}</p>}
              {open.includes(call)&&<><label htmlFor="operator-note">Operator note <span>(optional)</span></label><input id="operator-note" value={note} maxLength={500} onChange={event=>setNote(event.target.value)} placeholder="Record details for the audit log"/><div className="actions"><button onClick={()=>record('Callback requested')}>Request callback</button><button onClick={()=>record('Simulated dispatch authorised')}>Authorise simulated dispatch</button><button className="primary" onClick={()=>record('Review completed')}>Complete review</button></div></>}
            </div>
          </>:<p className="empty">Select a call or run a simulated scenario.</p>}
          </section>
        </div>
      </>}
      {view==='Audit log'&&<section className="panel data-panel" tabIndex={0} aria-label={view}>{audit.length?<table><thead><tr><th>Time</th><th>Call</th><th>Operator action</th><th>Note</th></tr></thead><tbody>{audit.map((event,i)=><tr key={i}><td>{clock(event.time)}</td><td>{displayId(event.call)}</td><td>{event.type}</td><td>{event.note||'—'}</td></tr>)}</tbody></table>:<p className="empty">Review a call and record an operator action to populate this log.</p>}</section>}
      {view==='Evaluation'&&<section className="panel data-panel" tabIndex={0} aria-label={view}><table><thead><tr><th>Scenario</th><th>Expected urgency</th><th>Observed urgency</th><th>Outcome</th></tr></thead><tbody>{scenarios.map(item=>{const actual=assess(item.translation||item.text,item.dropped).urgency;return <tr key={item.title}><td>{item.title}</td><td>{item.expected}</td><td>{actual}</td><td>{actual===item.expected?'Match':'Mismatch'}</td></tr>;})}</tbody></table><p className="eval-note">The Kannada scenario uses a scripted translation. These fixtures check the triage rules and do not measure speech or translation accuracy.</p></section>}
      <footer><span>Sentinel112 · Team ImpactX</span><span>Fictional calls · All dispatch actions are simulated</span></footer>
    </main>
  </>;
}
createRoot(document.getElementById('root')).render(<App/>);
