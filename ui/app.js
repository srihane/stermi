import {invoke, Channel} from '@tauri-apps/api/core'
import {Terminal} from '@xterm/xterm'
import {FitAddon} from '@xterm/addon-fit'
import {SearchAddon} from '@xterm/addon-search'
import '@xterm/xterm/css/xterm.css'
import {createIcons,Server,SquareTerminal,Plus,FolderOpen,Columns2,Search,PanelRight,GitBranch,RefreshCw,ArrowDown,X,Folder} from 'lucide'
import {setupServers} from './servers.js'
createIcons({icons:{Server,SquareTerminal,Plus,FolderOpen,Columns2,Search,PanelRight,GitBranch,RefreshCw,ArrowDown,X,Folder}})
const $=s=>document.querySelector(s)
function el(tag,parent,text='',cls=''){
 const e=document.createElement(tag)
 e.textContent=text
 e.className=cls
 parent.append(e)
 return e
}
let current,seq=0,request=0,profiles,home
const tabs=[], select=$('select'), repo=$('#repo')
const active=()=>current?.active
function footer(){
 const p=active()
 $('#path').textContent=p.server?.host||p.cwd
 $('#size').textContent=p.term.cols+' × '+p.term.rows
 $('#shell').textContent=p.dead?'Session terminée':p.name
}
async function refresh(){
 if(!active()||$('aside').hidden)return
 const token=++request
 if(active().server){
  repo.textContent='Session SSH · Git distant disponible en ligne de commande.'
  return
 }
 const cwd=active().cwd
 try{
  const {branch,files,commits}=await invoke('status',{cwd})
  if(token!==request)return
  repo.replaceChildren()
  el('div',repo,branch,'branch')
  el('h3',repo,'Changements · '+files.length)
  if(!files.length)el('p',repo,'Aucun changement')
  for(const [code,path] of files.slice(0,200)){
   const row=el('div',repo,'','row')
   el('code',row,code)
   el('span',row,path).title=path
  }
  if(files.length>200)el('p',repo,'+ '+(files.length-200)+' fichiers')
  el('h3',repo,'Derniers commits')
  if(!commits.length)el('p',repo,'Aucun commit')
  for(const [hash,title] of commits){
   const item=el('div',repo,'','commit')
   el('span',item,title).title=title
   el('small',item,hash)
  }
 }catch(e){
  if(token!==request)return
  repo.replaceChildren()
  el('p',repo,String(e))
 }
}
function focus(p){
 const changed=active()!==p
 current=p.tab
 current.active=p
 for(const t of tabs){
  t.page.hidden=t!==current
  t.button.classList.toggle('on',t===current)
 }
 for(const v of current.panes)v.box.classList.toggle('selected',v===p)
 footer()
 if(changed){repo.replaceChildren();refresh()}
 p.term.focus()
}
function close(p){
 const t=p.tab
 p.closed=true
 p.observer.disconnect()
 p.term.dispose()
 p.box.remove()
 invoke('close_session',{id:p.id})
 t.panes.splice(t.panes.indexOf(p),1)
 if(!t.panes.length){
  t.page.remove()
  t.button.remove()
  tabs.splice(tabs.indexOf(t),1)
  if(t===current){
   current=null
   if(tabs.length)focus(tabs.at(-1).active)
   else create()
  }
 }else if(active()===p)focus(t.panes[0])
}
async function create(cwd=active()?.cwd||home,split=false,server=null){
 const profile=select.selectedIndex,name=server?'SSH · '+server.label:profiles[profile][0]
 let tab=current
 if(!split||!tab){
  tab={panes:[],page:el('section',$('article')),button:el('button',$('nav'))}
  tabs.push(tab)
  el('span',tab.button,server?.label||cwd.split(/[\\/]/).filter(Boolean).pop()||name)
  tab.button.title=server?.host||cwd
  tab.button.onclick=()=>focus(tab.active)
  el('em',tab.button,'×').onclick=e=>{e.stopPropagation();for(const p of [...tab.panes])close(p)}
  tab.button.scrollIntoView({block:'nearest'})
 }else if(tab.panes.length>=3)return
 const id=++seq,box=el('div',tab.page,'','pane'),bar=el('div',box,'','bar')
 el('b',bar,'❯_')
 el('span',bar,name)
 const x=el('button',bar,'×')
 x.title='Fermer la session'
 const host=el('div',box,'','host')
 const term=new Terminal({cursorBlink:true,fontFamily:'Cascadia Mono, Menlo, Consolas, monospace',fontSize:15,lineHeight:1.26,scrollback:10000,theme:{background:'#101217',foreground:'#e0e5ee',cursor:'#66e4bc',selectionBackground:'#365367',green:'#66e4bc',blue:'#85b5ff',red:'#ff8898',yellow:'#ffd389'}})
 const fit=new FitAddon(),search=new SearchAddon()
 term.loadAddon(fit)
 term.loadAddon(search)
 term.open(host)
 const p={term,box,id,name,cwd,tab,search,server}
 tab.panes.push(p)
 x.onclick=()=>close(p)
 box.onmousedown=()=>{if(active()!==p)focus(p)}
 term.textarea.addEventListener('focus',()=>{if(active()!==p)focus(p)})
 focus(p)
 fit.fit()
 const resize=()=>{if(host.clientWidth>40){fit.fit();if(active()===p)footer()}}
 p.observer=new ResizeObserver(resize)
 p.observer.observe(host)
 term.onResize(({cols,rows})=>{if(p.ready&&!p.dead)invoke('resize',{id,cols,rows}).catch(console.error)})
 term.onData(data=>{if(!p.dead)invoke('write_session',{id,data}).catch(console.error)})
 term.attachCustomKeyEventHandler(e=>{
  const k=e.key.toLowerCase()
  if((e.metaKey||e.ctrlKey&&e.shiftKey)&&['t','d','w','f'].includes(k))return false
  if((e.metaKey||e.ctrlKey)&&k==='c'&&term.hasSelection()){
   if(e.type==='keydown')navigator.clipboard.writeText(term.getSelection())
   return false
  }
  if((e.metaKey||e.ctrlKey)&&k==='v')return false
  return true
 })
 const output=new Channel()
 output.onmessage=bytes=>{
  if(p.closed)return
  if(bytes.length)term.write(new Uint8Array(bytes))
  else{
   p.dead=true
   term.writeln('\r\n[Session terminée]')
   invoke('close_session',{id})
   footer()
  }
 }
 try{
  await invoke('open_session',{id,profile,server,cwd,cols:term.cols,rows:term.rows,output})
  if(p.closed)return invoke('close_session',{id})
  p.ready=true
  if(!p.dead)await invoke('resize',{id,cols:term.cols,rows:term.rows})
 }catch(e){if(!p.closed){p.dead=true;term.writeln(String(e));footer()}}
}
$('#plus').onclick=()=>create()
$('#split').onclick=()=>create(undefined,true)
$('#folder').onclick=$('#choose').onclick=async()=>{const path=await invoke('folder');if(path)create(path)}
$('#panel').onclick=()=>{$('aside').hidden=!$('aside').hidden;refresh()}
$('#refresh').onclick=refresh
$('#find').onclick=()=>{$('form').hidden=false;$('input').focus()}
$('#hide').onclick=()=>{$('form').hidden=true;active().term.focus()}
$('form').onsubmit=e=>{e.preventDefault();active().search.findNext($('input').value)}
window.addEventListener('keydown',e=>{
 if($('#ssh').open)return
 if(e.key==='Escape'&&!$('form').hidden)$('#hide').click()
 if(!active()||!(e.metaKey||e.ctrlKey&&e.shiftKey))return
 const fn={t:()=>create(),d:()=>create(undefined,true),w:()=>close(active()),f:()=>$('#find').click()}[e.key.toLowerCase()]
 if(fn){e.preventDefault();fn()}
},true)
async function init(){
 ;[profiles,home]=await Promise.all([invoke('profiles'),invoke('home')])
 for(const [name] of profiles)el('option',select,name)
 select.value=profiles.some(([name])=>name===localStorage.shell)?localStorage.shell:profiles[0][0]
 select.onchange=()=>{localStorage.shell=select.value}
 if(await invoke("smoke_mode"))select.selectedIndex=0
 setupServers(server=>create(home,false,server))
 await create()
 setInterval(()=>{if(document.hasFocus())refresh()},5000)
}
init().then(smoke).catch(e=>el('p',$('article'),String(e)))

async function smoke(){
 if(!await invoke('smoke_mode'))return
 const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
 const p=active()
 await delay(800)
 p.term.input("echo 'STERMI")
 p.term.input(' ')
 p.term.input(' ')
 p.term.input("OK'\r")
 for(let i=0;i<80;i++){
  await delay(150)
  const b=p.term.buffer.active
  const expected='STERMI  OK'
  const rendered=p.box.querySelector('.xterm-rows')
  if(Array.from({length:b.length},(_,n)=>b.getLine(n).translateToString(true)).includes(expected)
     && [...rendered.children].some(row=>row.innerText.trimEnd()===expected)){
   await create(p.cwd,true)
   const ok=active().ready && current.panes.length===2
   close(active())
   await invoke('finish_smoke',{ok:ok && active()===p})
   return
  }
 }
 await invoke('finish_smoke',{ok:false})
}
