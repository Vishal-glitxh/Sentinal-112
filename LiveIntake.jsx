import React, {useEffect, useRef, useState} from 'react';
import replay from './assets/kannada-replay.json';
import recording from './assets/kannada-call.m4a';
import {assess} from './assessment.mjs';

const DRAFT_KEY = 'sentinel112-live-intake';
const ACTIVE = 'In progress';

function restoreDraft() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(DRAFT_KEY));
    if (saved?.id) {
      return saved.status === ACTIVE ? {...saved, status:'Interrupted', dropped:true} : saved;
    }
  } catch {}
  return null;
}

export default function LiveIntake({onSave, hidden}) {
  const [draft,setDraft] = useState(restoreDraft);
  const [interim,setInterim] = useState('');
  const [notice,setNotice] = useState('');
  const [saving,setSaving] = useState(false);
  const pendingSpeech = useRef('');
  const media = useRef(null);
  const recognizer = useRef(null);
  const timers = useRef([]);
  const latest = useRef(draft);
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;

  function update(next) {
    latest.current = next;
    setDraft(next);
    try {
      if (next) sessionStorage.setItem(DRAFT_KEY,JSON.stringify(next));
      else sessionStorage.removeItem(DRAFT_KEY);
    } catch {}
  }

  function stopInputs() {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    media.current?.pause();
    media.current = null;
    const recognition = recognizer.current;
    recognizer.current = null;
    recognition?.abort();
  }
  useEffect(() => stopInputs, []);

  function finish(status, dropped) {
    const current = latest.current;
    if (current?.status !== ACTIVE) return;
    const text = [current.text,pendingSpeech.current].filter(Boolean).join(' ').slice(0,30000);
    update({...current,text,status,dropped});
    pendingSpeech.current = '';
    setInterim('');
    stopInputs();
  }

  function start(source) {
    const next = {id:crypto.randomUUID(),source,status:ACTIVE,text:'',translation:'',dropped:false};
    setNotice('');
    update(next);
    if (source === 'replay') {
      const audio = new Audio(recording);
      media.current = audio;
      audio.play().catch(() => {
        if (media.current === audio) setNotice('Audio playback is unavailable. Follow the scripted captions below.');
      });
      for (const cue of replay.cues) {
        timers.current.push(setTimeout(() => {
          const current = latest.current;
          update({...current,text:[current.text,cue.source].filter(Boolean).join('\n'),
            translation:[current.translation,cue.english].filter(Boolean).join('\n')});
        },cue.at));
      }
      timers.current.push(setTimeout(() => finish('Connection dropped',true),replay.end));
    } else if (source === 'microphone') {
      try {
        const recognition = new Speech();
        recognizer.current = recognition;
        recognition.lang = 'en-IN';
        recognition.interimResults = true;
        recognition.continuous = true;
        recognition.onresult = event => {
          if (recognizer.current !== recognition) return;
          const results = Array.from(event.results);
          const final = results.filter(result => result.isFinal).map(result => result[0].transcript).join(' ').trim();
          pendingSpeech.current = results.filter(result => !result.isFinal).map(result => result[0].transcript).join(' ').trim();
          setInterim(pendingSpeech.current);
          if (final) update({...latest.current,text:final.slice(0,30000)});
        };
        recognition.onend = () => {
          if (recognizer.current === recognition) finish('Capture ended',false);
        };
        recognition.onerror = () => {
          if (recognizer.current !== recognition) return;
          setNotice('Microphone transcription stopped. You can finish the transcript by typing.');
          finish('Capture ended',false);
        };
        recognition.start();
      } catch {
        setNotice('Microphone transcription could not start. You can enter the transcript by typing.');
        finish('Capture ended',false);
      }
    }
  }

  async function save(event) {
    event.preventDefault();
    if (!draft || draft.status === ACTIVE || saving) return;
    setSaving(true);
    setNotice('');
    try {
      const scripted = draft.source === 'replay';
      const saved = await onSave({
        intakeId:draft.id,
        title:scripted?'Kannada road accident (live replay)':'Operator intake',
        language:scripted?'Kannada':'English',
        text:draft.text.trim(), translation:draft.translation.trim(), dropped:draft.dropped,
      });
      if (saved) update(null);
      else setNotice('The call could not be saved. Your draft is retained. Try again.');
    } finally {
      setSaving(false);
    }
  }

  const active = draft?.status === ACTIVE;
  const replaying = draft?.source === 'replay';
  const assessment = draft && assess(replaying ? draft.translation : draft.text, draft.dropped);
  return <section hidden={hidden} className="panel intake" aria-label="Live intake">
    <div className="panel-head"><h2>Call intake</h2>{draft&&<span className="intake-status" role="status">{draft.status}</span>}</div>
    <div className="intake-body">
      {notice&&<p role="status" className="intake-notice">{notice}</p>}
      {!draft ? <>
        <p>Start a simulated call and follow the evidence as it arrives.</p>
        <div className="actions intake-controls">
          <button className="primary" onClick={()=>start('replay')}>Play Kannada call</button>
          {Speech&&<button onClick={()=>start('microphone')}>Start microphone (English)</button>}
          <button onClick={()=>start('operator')}>Start typed intake</button>
        </div>
        <p className="intake-note">The replay uses a synthetic Kannada recording with scripted captions. Browser microphone transcription may use an online speech service.</p>
      </> : <form onSubmit={save}>
        <div className="intake-grid">
          <div className="intake-transcript">
            {replaying&&<><h3>Kannada transcript · scripted</h3><blockquote lang="kn">{draft.text || '…'}</blockquote></>}
            {active && draft.source!=='operator' ? <>
              <h3>{replaying?'English captions · scripted':'Call transcript'}</h3>
              <blockquote>{(replaying ? draft.translation : draft.text) || 'Waiting for speech…'}</blockquote>
              {interim&&<p className="intake-note">Unconfirmed speech: {interim}</p>}
            </> : <>
              <label htmlFor="intake-transcript">{replaying?'Review English captions':'Call transcript'}</label>
              <textarea id="intake-transcript" rows={5} maxLength={30000} value={replaying?draft.translation:draft.text}
                onChange={event=>update({...draft,[replaying?'translation':'text']:event.target.value})}/>
            </>}
          </div>
          <aside className="intake-evidence" aria-label="Live assessment">
            <h3>Provisional urgency</h3>
            <strong className={assessment.urgency==='Immediate'?'intake-immediate':''} role="status">{assessment.urgency}</strong>
            <ul>{assessment.evidence.map(item=><li key={item}>{item}</li>)}</ul>
            <dl>
              <dt>Suggested service</dt><dd>{assessment.service}</dd>
              <dt>Reported location</dt><dd>{assessment.location || 'Unavailable'}</dd>
              <dt>Still needed</dt><dd>Confirm the exact location.</dd>
              <dt>Suggested follow-up</dt><dd>{assessment.followUp}</dd>
            </dl>
          </aside>
        </div>
        <div className="actions">
          {active ? <>
            <button type="button" onClick={()=>finish('Call ended',false)}>End call</button>
            <button type="button" onClick={()=>finish('Connection dropped',true)}>Mark connection dropped</button>
          </> : <button className="primary" disabled={saving}>{saving?'Saving…':'Save to queue'}</button>}
        </div>
      </form>}
    </div>
  </section>;
}
