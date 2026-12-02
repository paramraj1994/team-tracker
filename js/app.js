(function(){
  var STATUSES=["To do","In progress","Blocked","Done"];
  var BAR={"To do":"var(--todo-bar)","In progress":"var(--prog-bar)","Blocked":"var(--block-bar)","Done":"var(--done-bar)"};
  var PRI={High:0,Medium:1,Low:2};
  var db=null, assets=null, downloads=null, gmail=null, tasks={}, pickFor=null, view="board", sortDir=1;
  var $=function(id){return document.getElementById(id);};
  var statusEl=$("status"), rowsEl=$("rows"), pick=$("filePick"), addBtn=$("addBtn");

  try{var v=localStorage.getItem("tt-view");if(v==="list"||v==="board")view=v;}catch(e){}

  function say(msg,err){statusEl.textContent=msg||"";statusEl.className="status"+(err?" err":"");}
  function fmtSize(b){if(!b&&b!==0)return"";b=+b;if(b<1024)return b+" B";if(b<1048576)return Math.round(b/1024)+" KB";return(b/1048576).toFixed(1)+" MB";}
  function el(tag,props,text){var e=document.createElement(tag);if(props)for(var k in props)e.setAttribute(k,props[k]);if(text!=null)e.textContent=text;return e;}
  function today(){var d=new Date();d.setHours(0,0,0,0);return d;}
  function parseDue(s){if(!s)return null;var p=s.split("-");if(p.length!==3)return null;return new Date(+p[0],+p[1]-1,+p[2]);}
  function stOf(t){return STATUSES.indexOf(t.status)>=0?t.status:"To do";}
  function priOf(t){return PRI.hasOwnProperty(t.priority)?t.priority:"Medium";}
  function isLate(t){var d=parseDue(t.due);return !!d&&stOf(t)!=="Done"&&d<today();}
  function dueText(t){var d=parseDue(t.due);if(!d)return"No date";var diff=Math.round((d-today())/864e5);
    if(diff===0)return"Today";if(diff===1)return"Tomorrow";if(diff===-1)return"Yesterday";
    if(diff<0)return Math.abs(diff)+" days late";
    return d.toLocaleDateString(undefined,{month:"short",day:"numeric"});}

  function save(id,patch){
    if(!db||!id)return;
    if(myId){patch.updatedBy=myId;patch.updatedAt=Date.now();}
    db.collection("tasks").doc(id).update(patch).catch(function(e){
      say(e&&e.code==="invalid_argument"?"That change wasn’t allowed. Check that your account has access.":"That change didn’t save. Check your connection and try again.",true);
    });
  }

  /* ---------- dashboard ---------- */
  function renderDash(all){
    var n=all.length, c={"To do":0,"In progress":0,"Blocked":0,"Done":0}, late=0;
    all.forEach(function(t){c[stOf(t)]++;if(isLate(t))late++;});
    var pct=n?Math.round(c.Done/n*100):0;
    $("pct").textContent="";$("pct").appendChild(document.createTextNode(String(pct)));$("pct").appendChild(el("small",null,"%"));
    $("pctLabel").textContent=n?(c.Done+" of "+n+" tasks done"):"No tasks yet";
    var stack=$("stack"),lg=$("legend");stack.textContent="";lg.textContent="";
    STATUSES.forEach(function(s){
      if(n&&c[s]){var sp=el("span",{title:s+": "+c[s]});sp.style.width=(c[s]/n*100)+"%";sp.style.background=BAR[s];stack.appendChild(sp);}
      var l=el("span");var i=el("i");i.style.background=BAR[s];l.appendChild(i);l.appendChild(document.createTextNode(s+" "+c[s]));lg.appendChild(l);
    });
    var tiles=$("tiles");tiles.textContent="";
    [["Open",c["To do"]+c["In progress"]+c.Blocked,""],["In progress",c["In progress"],"In progress"],["Blocked",c.Blocked,"Blocked"],["Overdue",late,"__late"]].forEach(function(x){
      var b=el("button",{type:"button","class":"tile"+((x[0]==="Overdue"||x[0]==="Blocked")&&x[1]?" warn":""),title:"Show these tasks"});
      b.appendChild(el("b",null,String(x[1])));b.appendChild(el("span",null,x[0]));
      b.addEventListener("click",function(){$("fStatus").value=x[2];renderWork();$("kanban").scrollIntoView({behavior:"smooth",block:"start"});});
      tiles.appendChild(b);
    });
    var by={};all.forEach(function(t){var o=(t.owner||"").trim()||"Unassigned";by[o]=by[o]||{open:0,done:0};if(stOf(t)==="Done")by[o].done++;else by[o].open++;});
    var names=Object.keys(by).sort(function(a,b){return by[b].open-by[a].open||a.localeCompare(b);});
    var max=1;names.forEach(function(k){max=Math.max(max,by[k].open+by[k].done);});
    var ow=$("owners");ow.textContent="";
    if(!names.length)ow.appendChild(el("p",{"class":"none"},"Owners appear here once tasks are assigned."));
    names.slice(0,6).forEach(function(k){
      var row=el("div",{"class":"owner"});row.appendChild(el("span",{"class":"nm",title:k},k));
      var st=el("div",{"class":"stack"});st.style.height="10px";
      var a=el("span");a.style.width=(by[k].open/max*100)+"%";a.style.background="var(--prog-bar)";
      var d=el("span");d.style.width=(by[k].done/max*100)+"%";d.style.background="var(--done-bar)";
      st.appendChild(a);st.appendChild(d);row.appendChild(st);
      row.appendChild(el("span",{"class":"ct",title:by[k].open+" open, "+by[k].done+" done"},by[k].open+" open"));
      ow.appendChild(row);
    });
    var horizon=new Date(today().getTime()+7*864e5);
    var soon=all.filter(function(t){var d=parseDue(t.due);return d&&stOf(t)!=="Done"&&d<=horizon;})
      .sort(function(a,b){return parseDue(a.due)-parseDue(b.due);});
    var ul=$("dueSoon");ul.textContent="";
    if(!soon.length)ul.appendChild(el("li",{"class":"none"},"Nothing due this week."));
    soon.slice(0,6).forEach(function(t){
      var li=el("li");li.appendChild(el("span",null,(t.title||"Untitled")+((t.owner||"").trim()?" · "+t.owner.trim():"")));
      li.appendChild(el("span",{"class":"when"+(isLate(t)?" late":"")},dueText(t)));ul.appendChild(li);
    });
  }

  /* ---------- filters ---------- */
  function filtered(){
    var q=$("q").value.trim().toLowerCase(), o=$("fOwner").value, s=$("fStatus").value;
    return list().filter(function(t){
      if(q&&((t.title||"")+" "+(t.notes||"")+" "+(t.owner||"")).toLowerCase().indexOf(q)<0)return false;
      if(o&&((t.owner||"").trim()||"Unassigned")!==o)return false;
      if(s==="__late"&&!isLate(t))return false;
      if(s&&s!=="__late"&&stOf(t)!==s)return false;
      return true;
    });
  }
  function list(){return Object.keys(tasks).map(function(k){return tasks[k];});}
  function byDue(a,b){var x=parseDue(a.due),y=parseDue(b.due);
    if(x&&y&&x-y)return (x-y)*sortDir; if(x&&!y)return -1; if(!x&&y)return 1;
    return (PRI[priOf(a)]-PRI[priOf(b)])||((a.createdAt||0)-(b.createdAt||0));}
  function refreshOwners(){
    var sel=$("fOwner"),cur=sel.value,seen={};
    list().forEach(function(t){seen[(t.owner||"").trim()||"Unassigned"]=1;});
    var names=Object.keys(seen).sort();
    var sig=names.join("|");if(sel._sig===sig)return;sel._sig=sig;
    sel.textContent="";sel.appendChild(el("option",{value:""},"Everyone"));
    names.forEach(function(n){sel.appendChild(el("option",{value:n},n));});
    sel.value=names.indexOf(cur)>=0?cur:"";
  }

  /* ---------- board view ---------- */
  var dragging=null;
  function renderBoard(items){
    if(dragging)return;
    var kb=$("kanban"), ae=document.activeElement;
    if(ae&&ae.tagName==="SELECT"&&kb.contains(ae)){boardPending=true;return;}
    boardPending=false;kb.textContent="";
    STATUSES.forEach(function(s){
      var col=el("div",{"class":"col","data-status":s});
      var h=el("div",{"class":"colhead"});var l=el("span");var dot=el("span",{"class":"dot"});dot.style.background=BAR[s];
      l.appendChild(dot);l.appendChild(document.createTextNode(s));h.appendChild(l);
      var inCol=items.filter(function(t){return stOf(t)===s;}).sort(byDue);
      h.appendChild(el("span",{"class":"n"},String(inCol.length)));col.appendChild(h);
      inCol.forEach(function(t){col.appendChild(card(t));});
      if(!inCol.length)col.appendChild(el("p",{"class":"none"},s==="Done"?"Finished work lands here.":"Nothing here."));
      col.addEventListener("dragover",function(e){if(dragging){e.preventDefault();col.classList.add("over");}});
      col.addEventListener("dragleave",function(){col.classList.remove("over");});
      col.addEventListener("drop",function(e){e.preventDefault();col.classList.remove("over");
        var id=dragging;dragging=null;if(id&&tasks[id]&&stOf(tasks[id])!==s){tasks[id].status=s;save(id,{status:s});}renderAll();});
      kb.appendChild(col);
    });
  }
  function card(t){
    var c=el("div",{"class":"card",draggable:"true"});
    c.appendChild(el("div",{"class":"t"},t.title||"Untitled"));
    var m=el("div",{"class":"meta"});
    m.appendChild(el("span",null,(t.owner||"").trim()||"Unassigned"));
    if(t.due)m.appendChild(el("span",{"class":isLate(t)?"late":""},dueText(t)));
    if(priOf(t)!=="Medium")m.appendChild(el("span",{"class":priOf(t)==="High"?"hi":""},priOf(t)+" priority"));
    var nf=(t.files||[]).length;if(nf)m.appendChild(el("span",null,"📎 "+nf));
    var ed=editorsOf(t._id);if(ed)m.appendChild(el("span",{"class":"editing"},"✎ "+ed));
    c.appendChild(m);
    var bl=byLine(t);if(bl)c.appendChild(el("div",{"class":"by"},bl));
    var mv=el("select",{"class":"mv","aria-label":"Move “"+(t.title||"task")+"” to"});
    STATUSES.forEach(function(s){mv.appendChild(el("option",{value:s},s===stOf(t)?"Status: "+s:"Move to "+s));});
    mv.value=stOf(t);
    mv.addEventListener("change",function(){t.status=mv.value;save(t._id,{status:mv.value});mv.blur();renderAll();});
    mv.addEventListener("focus",function(){setFocus(t._id);});
    mv.addEventListener("blur",function(){setFocus(null);});
    c.addEventListener("pointerdown",function(e){c.draggable=!e.target.closest("select,button,input,a,textarea");});
    var r2=el("div",{"class":"row2"});r2.appendChild(mv);
    var em=el("button",{type:"button","class":"mini",title:"Email about this task"},"✉ Email");
    em.addEventListener("click",function(){composeTask(tasks[t._id]||t);});
    r2.appendChild(em);c.appendChild(r2);
    c.addEventListener("dragstart",function(e){dragging=t._id;c.classList.add("dragging");try{e.dataTransfer.setData("text/plain",t._id);e.dataTransfer.effectAllowed="move";}catch(x){}});
    c.addEventListener("dragend",function(){c.classList.remove("dragging");if(dragging){dragging=null;renderAll();}});
    return c;
  }

  /* ---------- list view ---------- */
  function bindField(input,id,field){input.addEventListener("change",function(){var p={};p[field]=input.value;save(id,p);});}
  function setVal(input,v){if(document.activeElement!==input&&input.value!==(v||""))input.value=v||"";}
  function buildRow(id){
    var tr=el("tr");tr.dataset.id=id;
    var t=el("input",{"aria-label":"Task"});bindField(t,id,"title");
    var o=el("input",{"aria-label":"Owner",placeholder:"Unassigned"});bindField(o,id,"owner");
    var d=el("input",{type:"date","aria-label":"Due date"});bindField(d,id,"due");
    var p=el("select",{"aria-label":"Priority","class":"pri"});["High","Medium","Low"].forEach(function(v){p.appendChild(el("option",{value:v},v));});
    p.addEventListener("change",function(){p.dataset.p=p.value;save(id,{priority:p.value});});
    var s=el("select",{"aria-label":"Status","class":"pill"});STATUSES.forEach(function(v){s.appendChild(el("option",{value:v},v));});
    s.addEventListener("change",function(){s.dataset.v=s.value;save(id,{status:s.value});});
    var files=el("div",{"class":"files"});
    var n=el("textarea",{"aria-label":"Notes",rows:"1",placeholder:"Add a note"});bindField(n,id,"notes");
    var del=el("button",{type:"button","class":"del","aria-label":"Delete task",title:"Delete task"},"×");
    del.addEventListener("click",function(){if(confirmDelete(id))db.collection("tasks").doc(id).delete().catch(function(){say("Couldn’t delete that task. Try again.",true);});});
    var mb=el("button",{type:"button","class":"mailbtn","aria-label":"Email about this task",title:"Email about this task"},"✉");
    mb.addEventListener("click",function(){if(tasks[id])composeTask(tasks[id]);});
    var acts=el("div",{"class":"rowacts"});acts.appendChild(mb);acts.appendChild(del);
    var tc=el("div");tc.appendChild(t);var who=el("div",{"class":"who"});tc.appendChild(who);
    [tc,o,d,p,s,files,n,acts].forEach(function(c){var td=el("td");td.appendChild(c);tr.appendChild(td);});
    tr.addEventListener("focusin",function(){setFocus(id);});
    tr.addEventListener("focusout",function(e){if(!tr.contains(e.relatedTarget))setFocus(null);});
    tr._f={t:t,o:o,d:d,p:p,s:s,files:files,n:n,who:who};return tr;
  }
  var armed=null;
  function confirmDelete(id){
    if(armed===id){armed=null;say("");return true;}
    armed=id;say("Click × again to delete “"+((tasks[id]&&tasks[id].title)||"this task")+"”.");
    setTimeout(function(){if(armed===id){armed=null;say("");}},4000);return false;
  }
  function renderList(items){
    items=items.slice().sort(byDue);
    var existing={};Array.prototype.forEach.call(rowsEl.children,function(r){existing[r.dataset.id]=r;});
    var keep={};items.forEach(function(t){keep[t._id]=1;});
    Object.keys(existing).forEach(function(id){if(!keep[id])rowsEl.removeChild(existing[id]);});
    items.forEach(function(task,idx){
      var id=task._id,tr=existing[id]||buildRow(id),f=tr._f;
      setVal(f.t,task.title);setVal(f.o,task.owner);setVal(f.d,task.due);setVal(f.n,task.notes);
      f.d.classList.toggle("late",isLate(task));
      if(document.activeElement!==f.p){f.p.value=priOf(task);f.p.dataset.p=priOf(task);}
      var st=stOf(task);if(document.activeElement!==f.s){f.s.value=st;f.s.dataset.v=st;}
      tr.classList.toggle("isdone",st==="Done");
      var sig=JSON.stringify(task.files||[])+(assets?"1":"0")+(mcp?"1":"0");
      if(f.files._sig!==sig){f.files._sig=sig;renderFiles(f.files,id,task.files);}
      var ed=editorsOf(id),bl=byLine(task);f.who.textContent="";
      if(ed)f.who.appendChild(el("span",{"class":"editing"},"✎ "+ed));
      if(bl)f.who.appendChild(el("span",null,bl));
      if(rowsEl.children[idx]!==tr)rowsEl.insertBefore(tr,rowsEl.children[idx]||null);
    });
    $("empty").hidden=items.length>0;
  }
  function renderFiles(box,id,files){
    box.textContent="";
    (files||[]).forEach(function(f,i){
      var chip=el("div",{"class":"file"});
      var a=el("a",{href:safeUrl(f.url)||"#",target:"_blank",rel:"noopener",title:f.name||"File"},f.name||"File");
      var x=el("button",{type:"button","aria-label":"Remove "+(f.name||"file"),title:"Remove file"},"×");
      x.addEventListener("click",function(){removeFile(id,i);});
      chip.appendChild(a);chip.appendChild(f.size?el("small",null,fmtSize(f.size)):el("small",{"class":"src"},"Drive"));chip.appendChild(x);box.appendChild(chip);
    });
    if(assets){var b=el("button",{type:"button","class":"attach"},"Attach file");
      b.addEventListener("click",function(){pickFor=id;pick.value="";pick.click();});box.appendChild(b);}
    if(mcp){var g=el("button",{type:"button","class":"attach"},"Link from Drive");
      g.addEventListener("click",function(){openDrive("attach",id);});box.appendChild(g);}
  }

  /* ---------- render ---------- */
  function renderWork(){
    var items=filtered();
    $("kanban").hidden=view!=="board";$("listWrap").hidden=view!=="list";
    $("vBoard").setAttribute("aria-pressed",String(view==="board"));$("vList").setAttribute("aria-pressed",String(view==="list"));
    if(view==="board")renderBoard(items);else renderList(items);
  }
  function renderAll(){refreshOwners();renderDash(list());renderWork();wantProfiles();}
  $("kanban").addEventListener("focusout",function(){setTimeout(function(){if(boardPending&&view==="board")renderWork();},0);});
  function setView(v){view=v;try{localStorage.setItem("tt-view",v);}catch(e){}renderWork();}
  $("vBoard").addEventListener("click",function(){setView("board");});
  $("vList").addEventListener("click",function(){setView("list");});
  ["q","fOwner","fStatus"].forEach(function(id){$(id).addEventListener(id==="q"?"input":"change",renderWork);});
  $("sortDue").addEventListener("click",function(){sortDir=-sortDir;renderWork();});

  function extOf(name){var m=/\.([^.]+)$/.exec(name||"");return m?m[1].toLowerCase():"";}

  /* attachments go to the uploader's Google Drive and are shared with your company domain */
  pick.addEventListener("change",function(){
    var file=pick.files&&pick.files[0], id=pickFor;
    if(!file||!id||!assets)return;
    if(file.size>50*1024*1024){say("“"+file.name+"” is larger than 50 MB. Share it from Google Drive and use Link from Drive instead.",true);return;}
    say("Uploading “"+file.name+"” to your Google Drive…");
    assets.upload(file).then(function(f){
      var cur=(tasks[id]&&tasks[id].files)||[];
      return db.collection("tasks").doc(id).update({files:cur.concat([{drive:true,id:String(f.id),name:file.name,size:file.size,url:safeUrl(f.viewUrl),type:file.type||""}])});
    }).then(function(){say("Attached “"+file.name+"”.");}).catch(function(e){
      var c=e&&e.code;
      if(c==="approval_required"||c==="needs_reauth"||c==="server_not_connected")say("Click Connect Google at the top, then attach the file again.",true);
      else if(c==="invalid_argument")say("You don’t have permission to change this task.",true);
      else say("The upload didn’t finish. Try again.",true);
    });
  });

  function removeFile(id,idx){
    var cur=((tasks[id]&&tasks[id].files)||[]).slice();cur.splice(idx,1);
    db.collection("tasks").doc(id).update({files:cur}).catch(function(){say("Couldn’t remove that file. Try again.",true);});
  }

  function addTask(){
    var ti=$("newTitle"),ow=$("newOwner"),du=$("newDue"),pr=$("newPri");var title=ti.value.trim();
    if(!title){ti.focus();say("Type a task first.",true);return;}
    addBtn.disabled=true;
    db.collection("tasks").add({title:title,owner:ow.value.trim(),due:du.value,priority:pr.value,status:"To do",notes:"",files:[],createdAt:Date.now(),createdBy:myId||null})
      .then(function(){ti.value="";ow.value="";du.value="";pr.value="Medium";say("");ti.focus();})
      .catch(function(e){say(e&&e.code==="invalid_argument"?"Your account can’t add tasks here.":"That task didn’t save. Try again.",true);})
      .then(function(){addBtn.disabled=false;});
  }
  addBtn.addEventListener("click",addTask);
  $("newTitle").addEventListener("keydown",function(e){if(e.key==="Enter")addTask();});

  /* ---------- collaboration ---------- */
  var user=null, room=null, myId=null, profs={}, peersList=[], boardPending=false, focusTask=null;
  function nameOf(id){var p=profs[id];return (p&&p.name)||"Someone";}
  function ago(ts){if(!ts)return "";var s=Math.max(0,(Date.now()-ts)/1000);if(s<60)return "just now";if(s<3600)return Math.floor(s/60)+"m ago";if(s<86400)return Math.floor(s/3600)+"h ago";return Math.floor(s/86400)+"d ago";}
  function byLine(t){var id=t.updatedBy||t.createdBy;if(!id||!user)return "";var ts=t.updatedBy?t.updatedAt:t.createdAt;
    return (t.updatedBy?"Edited by ":"Added by ")+(id===myId?"you":nameOf(id))+(ts?" · "+ago(ts):"");}
  function editorsOf(taskId){var seen={},out=[];
    peersList.forEach(function(p){if(p.isMe||p.kind!=="viewer")return;var pr=p.presence||{};if(pr.focus!==taskId)return;
      var k=p.by||p.peer;if(seen[k])return;seen[k]=1;out.push(p.by?nameOf(p.by):"Someone");});
    return out.length?out.join(", ")+(out.length>1?" are":" is")+" editing":"";}
  function setFocus(id){id=id||null;if(!room||focusTask===id)return;focusTask=id;room.presence({focus:id}).catch(function(){});}
  function wantProfiles(){
    if(!user)return;var ids={};
    list().forEach(function(t){if(t.updatedBy)ids[t.updatedBy]=1;if(t.createdBy)ids[t.createdBy]=1;});
    peersList.forEach(function(p){if(p.by)ids[p.by]=1;});
    for(var bk in books){if(books[bk].updatedBy)ids[books[bk].updatedBy]=1;}
    var all=Object.keys(ids);if(!all.some(function(i){return !profs[i];}))return;
    all.forEach(function(i){if(!profs[i])profs[i]={name:"",pending:true};});
    user.profiles(all).then(function(ps){var changed=false;
      for(var k in ps){if(!profs[k]||profs[k].pending||profs[k].name!==ps[k].name)changed=true;profs[k]=ps[k];}
      if(changed){renderAll();renderHere();renderSaved();}});
  }
  function renderHere(){
    var box=$("here");box.textContent="";if(!room){box.hidden=true;return;}
    var seen={},ppl=[];
    peersList.forEach(function(p){if(p.kind!=="viewer")return;var k=p.isMe?"__me":(p.by||p.peer);if(seen[k])return;seen[k]=1;ppl.push(p);});
    ppl.sort(function(a,b){return (b.isMe?1:0)-(a.isMe?1:0);});
    box.hidden=!ppl.length;
    ppl.slice(0,7).forEach(function(p){
      var pr=p.by?profs[p.by]:null, nm=p.isMe?"You":((pr&&pr.name)||"Someone");
      var f=p.presence&&p.presence.focus, tip=nm+(!p.isMe&&f&&tasks[f]?" — on “"+(tasks[f].title||"a task")+"”":"");
      var av;
      if(pr&&pr.avatarUrl){av=el("img",{alt:nm,title:tip,referrerpolicy:"no-referrer"});av.src=pr.avatarUrl;}
      else av=el("span",{"class":"av",title:tip,"aria-label":nm},(nm.charAt(0)||"?").toUpperCase());
      if(pr&&pr.color)av.style.setProperty("--c",pr.color);
      box.appendChild(av);
    });
    box.appendChild(el("span",{"class":"herelabel"},ppl.length===1?"Only you here":ppl.length+" here now"));
  }

  /* ---------- Google Drive ---------- */
  var mcp=null, DRIVE="Google Drive", drvMode=null, drvTask=null, preview=null;
  var IMPORT_MIME=["application/vnd.google-apps.spreadsheet","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","text/csv","application/vnd.google-apps.document","application/vnd.openxmlformats-officedocument.wordprocessingml.document","text/plain"];
  function safeUrl(u){return typeof u==="string"&&/^https:\/\//.test(u)?u:"";}
  function qs(s){return "'"+String(s).replace(/\\/g,"\\\\").replace(/'/g,"\\'")+"'";}
  function drvSay(m,err){var s=$("drvStatus");s.textContent=m||"";s.className="status"+(err?" err":"");}
  function mcpMsg(e){var c=e&&e.code;
    if(c==="needs_reauth")return "Your Google access expired. Click Connect Google at the top, then try again.";
    if(c==="approval_required"||c==="consent_required"||c==="not_in_manifest")return "Google Drive isn’t connected for this session. Click Connect Google at the top and allow access, then try again.";
    if(c==="server_not_connected"||c==="selection_required"||c==="server_not_found")return "Google sign-in is still loading or isn’t set up. Wait a moment and try again.";
    if(c==="blocked_by_policy")return "Your organization doesn’t allow Google Drive here.";
    if(c==="server_unavailable"||c==="rate_limited")return "Google Drive didn’t respond. Try again in a moment.";
    if(c==="tool_error")return "Google Drive couldn’t open that file. Check you have access to it.";
    return "Something went wrong talking to Google Drive. Try again.";}
  function kindOf(m){m=m||"";if(/spreadsheet|csv|excel/.test(m))return "Sheet";if(/document|wordprocessing|msword/.test(m))return "Doc";if(/presentation/.test(m))return "Slides";if(/pdf/.test(m))return "PDF";if(/folder/.test(m))return "Folder";if(/image/.test(m))return "Image";if(/video/.test(m))return "Video";if(/text/.test(m))return "Text";return "File";}
  function openDrive(mode,taskId){
    if(!mcp)return;drvMode=mode;drvTask=taskId||null;preview=null;
    $("drvTitle").textContent=mode==="import"?"Import tasks from Google Drive":mode==="acct"?"Pick a bank statement from Google Drive":"Link a Google Drive file";
    $("drvNote").textContent=mode==="acct"?"PDF, Google Sheet, Excel, CSV or images of the pages.":mode==="import"?"Pick a Sheet, Excel, CSV or Doc. Rows (or bullet points) become tasks.":"Pick a file to link to “"+((tasks[taskId]&&tasks[taskId].title)||"this task")+"”.";
    $("drvPick").hidden=false;$("drvPrev").hidden=true;$("drvQ").value="";$("drvList").textContent="";drvSay("");
    $("drv").showModal();driveSearch();
  }
  function driveSearch(){
    var term=$("drvQ").value.trim(), parts=["trashed = false","mimeType != 'application/vnd.google-apps.folder'"];
    if(term)parts.push("title contains "+qs(term));
    var mimes=drvMode==="import"?IMPORT_MIME:drvMode==="acct"?ACCT_MIME:null;
    if(mimes)parts.push("("+mimes.map(function(m){return "mimeType = "+qs(m);}).join(" or ")+(drvMode==="acct"?" or mimeType contains 'image/'":"")+")");
    var input={query:parts.join(" and "),pageSize:25,excludeContentSnippets:true};if(!term)input.orderBy="modifiedTime desc";
    drvSay(term?"Searching…":"Loading recent files…");$("drvGo").disabled=true;
    mcp.callTool(DRIVE,"search_files",input).then(function(r){
      var files=((r&&r.payload)||{}).files||[], ul=$("drvList");ul.textContent="";
      drvSay(files.length?"":(term?"No matching files.":"No files found."));
      files.forEach(function(f){
        var li=el("li"),b=el("button",{type:"button"});
        b.appendChild(el("span",{"class":"fn"},f.title||"Untitled"));
        var d=f.modifiedTime?new Date(f.modifiedTime):null;
        b.appendChild(el("span",{"class":"fm"},kindOf(f.mimeType)+(d&&!isNaN(d)?" · "+d.toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric"}):"")));
        b.addEventListener("click",function(){if(drvMode==="import")readForImport(f);else if(drvMode==="acct")acctFromDrive(f);else linkDrive(f);});
        li.appendChild(b);ul.appendChild(li);
      });
    }).catch(function(e){drvSay(mcpMsg(e),true);}).then(function(){$("drvGo").disabled=false;});
  }
  function linkDrive(f){
    var id=drvTask;if(!id||!tasks[id]||!db)return;
    var cur=tasks[id].files||[];
    if(cur.some(function(x){return x.drive&&x.id===f.id;})){drvSay("That file is already linked.",true);return;}
    var entry={drive:true,id:String(f.id),name:String(f.title||"Drive file"),url:safeUrl(f.viewUrl),type:String(f.mimeType||"")};
    drvSay("Linking…");
    db.collection("tasks").doc(id).update({files:cur.concat([entry])}).then(function(){$("drv").close();say("Linked “"+entry.name+"” from Google Drive.");})
      .catch(function(){drvSay("Couldn’t link that file. Try again.",true);});
  }
  function readForImport(f){
    drvSay("Reading “"+(f.title||"file")+"”…");
    mcp.callTool(DRIVE,"read_file_content",{fileId:f.id}).then(function(r){
      var p=(r&&r.payload)||{}, text=typeof p==="string"?p:(p.fileContent||"");
      var rows=parseTasks(text);
      if(!rows.length){drvSay("Couldn’t find any tasks in “"+(f.title||"that file")+"”. Use a sheet with a Task column, or a doc with a bulleted list.",true);return;}
      drvSay("");showPreview(f,rows);
    }).catch(function(e){drvSay(mcpMsg(e),true);});
  }
  function showPreview(f,rows){
    var have={};list().forEach(function(t){have[(t.title||"").trim().toLowerCase()]=1;});
    var seen={};rows.forEach(function(r){var k=r.title.toLowerCase();r.dup=!!(have[k]||seen[k]);seen[k]=1;});
    var fresh=rows.filter(function(r){return !r.dup;}).length, dups=rows.length-fresh;
    preview={file:f,rows:rows};
    $("prevHead").textContent="Found "+rows.length+" task"+(rows.length===1?"":"s")+" in “"+(f.title||"file")+"”"+(dups?" · "+dups+" already in the tracker":"");
    var tb=$("prevRows");tb.textContent="";
    rows.slice(0,100).forEach(function(r){var tr=el("tr",r.dup?{"class":"dup"}:null);
      [r.title,r.owner||"—",r.due||"—",r.priority,r.status].forEach(function(v){tr.appendChild(el("td",null,v));});tb.appendChild(tr);});
    if(rows.length>100){var tr=el("tr");var td=el("td",{colspan:"5"},"…and "+(rows.length-100)+" more");tr.appendChild(td);tb.appendChild(tr);}
    var go=$("prevGo");go.textContent=fresh?"Import "+fresh+" task"+(fresh===1?"":"s"):"Nothing new to import";go.disabled=!fresh;
    $("drvPick").hidden=true;$("drvPrev").hidden=false;
  }
  function doImport(){
    if(!preview||!db)return;
    var todo=preview.rows.filter(function(r){return !r.dup;}), name=preview.file.title||"Drive file", i=0, go=$("prevGo");
    go.disabled=true;$("prevBack").disabled=true;
    (function next(){
      if(i>=todo.length){$("prevBack").disabled=false;$("drv").close();say("Imported "+todo.length+" task"+(todo.length===1?"":"s")+" from “"+name+"”.");return;}
      var r=todo[i++];drvSay("Importing "+i+" of "+todo.length+"…");
      db.collection("tasks").add({title:r.title,owner:r.owner,due:r.due,priority:r.priority,status:r.status,notes:r.notes,files:[],createdAt:Date.now()+i,createdBy:myId||null})
        .then(next).catch(function(){$("prevBack").disabled=false;
          drvSay("Stopped after "+(i-1)+" of "+todo.length+" tasks. Run the import again to add the rest.",true);});
    })();
  }
  /* parsing Drive content into tasks */
  var COLS=[["owner",/(owner|assignee|assigned|responsible|\bwho\b|person)/i],["due",/(due|deadline|target date|end date|^date$|^by$)/i],["priority",/^(priority|pri\b|urgency)/i],["status",/^(status|state|stage|progress)/i],["notes",/^(notes?|comments?|details|remarks)/i],["title",/^(tasks?\b|title|item|action|to ?do|next step|description|activity|work)/i]];
  function clean(s){return String(s==null?"":s).replace(/\*\*|__/g,"").replace(/<br\s*\/?>/gi," ").trim();}
  function splitMd(line){var s=line.trim();if(s.charAt(0)==="|")s=s.slice(1);if(s.slice(-1)==="|")s=s.slice(0,-1);return s.split("|").map(clean);}
  function parseCSV(line){var out=[],cur="",q=false;for(var i=0;i<line.length;i++){var ch=line[i];
    if(q){if(ch==='"'){if(line[i+1]==='"'){cur+='"';i++;}else q=false;}else cur+=ch;}
    else if(ch==='"')q=true;else if(ch===","){out.push(clean(cur));cur="";}else cur+=ch;}
    out.push(clean(cur));return out;}
  function pad(n){return (n<10?"0":"")+n;}
  function ymd(y,m,d){var t=new Date(y,m-1,d);if(isNaN(t)||t.getMonth()!==m-1||t.getDate()!==d)return "";return y+"-"+pad(m)+"-"+pad(d);}
  function normDue(s){s=clean(s);if(!s)return "";var m=/^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);if(m)return ymd(+m[1],+m[2],+m[3]);
    m=/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/.exec(s);if(m){var y=+m[3];if(y<100)y+=2000;return ymd(y,+m[2],+m[1]);}
    if(/^\d{5}$/.test(s)){var x=new Date(Date.UTC(1899,11,30)+(+s)*864e5);return ymd(x.getUTCFullYear(),x.getUTCMonth()+1,x.getUTCDate());}
    if(/[a-z]/i.test(s)&&/\d/.test(s)){var d=new Date(s);if(!isNaN(d))return ymd(d.getFullYear(),d.getMonth()+1,d.getDate());}
    return "";}
  function normStatus(s){s=clean(s).toLowerCase();if(/done|complete|closed|finished|resolved/.test(s))return "Done";if(/block|stuck|hold|waiting/.test(s))return "Blocked";if(/progress|doing|started|ongoing|wip|active/.test(s))return "In progress";return "To do";}
  function normPri(s){s=clean(s).toLowerCase();if(/high|urgent|critical|p0|p1/.test(s))return "High";if(/low|p3|p4/.test(s))return "Low";return "Medium";}
  function mk(o){var notes=clean(o.notes),rawDue=clean(o.due),due=normDue(rawDue);if(rawDue&&!due)notes=(notes?notes+" · ":"")+"Due: "+rawDue;
    return {title:clean(o.title).slice(0,300),owner:clean(o.owner).slice(0,80),due:due,priority:normPri(o.priority),status:normStatus(o.status),notes:notes.slice(0,2000)};}
  function rowsToTasks(rows){
    rows=rows.filter(function(r){return r.some(function(c){return c;});});
    var map=null,hi=-1;
    for(var i=0;i<Math.min(rows.length,6)&&!map;i++){var m={};
      rows[i].forEach(function(c,j){for(var k=0;k<COLS.length;k++){var key=COLS[k][0];if(m[key]==null&&COLS[k][1].test(c)){m[key]=j;break;}}});
      if(m.title!=null){map=m;hi=i;}}
    var out=[];
    rows.slice(hi+1).forEach(function(r){
      var g=function(k){return map&&map[k]!=null?(r[map[k]]||""):"";};
      var o;
      if(map)o={title:g("title"),owner:g("owner"),due:g("due"),priority:g("priority"),status:g("status"),notes:g("notes")};
      else{var cells=r.filter(function(c){return c;});o={title:cells[0],notes:cells.slice(1).join(" · ")};}
      if(clean(o.title))out.push(mk(o));
    });
    return out;}
  function parseTasks(text){
    var lines=String(text||"").split(/\r?\n/),tables=[],cur=null;
    lines.forEach(function(l){
      if(/^\s*\|.*\|\s*$/.test(l)){var cells=splitMd(l);
        if(cells.every(function(c){return c===""||/^:?-+:?$/.test(c);})&&cells.some(function(c){return c;}))return;
        if(!cur){cur=[];tables.push(cur);}cur.push(cells);}
      else cur=null;});
    if(tables.length){var all=[];tables.forEach(function(t){all=all.concat(rowsToTasks(t));});return all;}
    var body=lines.filter(function(l){return l.trim();});
    if(body.length>1&&body.filter(function(l){return l.indexOf(",")>=0;}).length>=body.length*0.6)return rowsToTasks(body.map(parseCSV));
    var out=[];body.forEach(function(l){var m=/^\s*(?:[-*•]|\d+[.)]|\[[ xX]?\])\s+(.+)$/.exec(l);if(m&&clean(m[1]))out.push(mk({title:m[1]}));});
    return out;}
  $("drvBtn").addEventListener("click",function(){openDrive("import");});
  $("drvGo").addEventListener("click",driveSearch);
  $("drvQ").addEventListener("keydown",function(e){if(e.key==="Enter"){e.preventDefault();driveSearch();}});
  $("prevBack").addEventListener("click",function(){$("drvPrev").hidden=true;$("drvPick").hidden=false;drvSay("");});
  $("prevGo").addEventListener("click",doImport);
  Array.prototype.forEach.call(document.querySelectorAll("[data-close]"),function(b){b.addEventListener("click",function(){b.closest("dialog").close();});});

  /* ---------- Email ---------- */
  var TRACKER_URL=location.href.split("#")[0], mailCtx=null, myEmail="";
  function validEmail(s){return /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(s);}
  function recips(){return $("mTo").value.split(/[,;\s]+/).map(function(s){return s.trim();}).filter(Boolean);}
  function mSay(m,err){var s=$("mStatus");s.textContent=m||"";s.className="status"+(err?" err":"");}
  function emailFor(owner){owner=(owner||"").trim().toLowerCase();if(!owner)return "";
    var hit=list().filter(function(t){return (t.owner||"").trim().toLowerCase()===owner&&t.ownerEmail;})[0];return hit?hit.ownerEmail:"";}
  function fmtDate(s){var d=parseDue(s);return d?d.toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric"}):"No due date";}
  function composeTask(t){
    var owner=(t.owner||"").trim();
    var L=["Hi "+(owner||"team")+",","","Quick update on “"+(t.title||"Untitled")+"”:","","• Status: "+stOf(t),"• Due: "+fmtDate(t.due)+(isLate(t)?" ("+dueText(t)+")":""),"• Priority: "+priOf(t)];
    if((t.notes||"").trim())L.push("","Notes: "+t.notes.trim());
    var fs=t.files||[];if(fs.length){L.push("","Attachments:");fs.forEach(function(f){L.push("• "+(f.name||"File")+(safeUrl(f.url)?" — "+f.url:""));});}
    L.push("","Full tracker: "+TRACKER_URL);
    openMail({taskId:t._id,title:"Email about this task",to:t.ownerEmail||emailFor(owner),subject:"Task update: "+(t.title||"Untitled"),body:L.join("\n")});
  }
  function composeSummary(){
    var all=list(),n=all.length,c={"To do":0,"In progress":0,"Blocked":0,"Done":0};all.forEach(function(t){c[stOf(t)]++;});
    var late=all.filter(isLate).sort(byDue), blocked=all.filter(function(t){return stOf(t)==="Blocked";});
    var horizon=new Date(today().getTime()+7*864e5);
    var soon=all.filter(function(t){var d=parseDue(t.due);return d&&stOf(t)!=="Done"&&d>=today()&&d<=horizon;}).sort(byDue);
    var item=function(t){return "• "+(t.title||"Untitled")+" — "+(((t.owner||"").trim())||"Unassigned")+(t.due?" ("+dueText(t)+")":"");};
    var dstr=new Date().toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric"});
    var L=["Hi team,","","Here’s where things stand on "+dstr+":","","Progress: "+c.Done+" of "+n+" tasks done ("+(n?Math.round(c.Done/n*100):0)+"%)","To do: "+c["To do"]+" · In progress: "+c["In progress"]+" · Blocked: "+c.Blocked+" · Overdue: "+late.length];
    if(late.length){L.push("","Overdue:");late.forEach(function(t){L.push(item(t));});}
    if(blocked.length){L.push("","Blocked:");blocked.forEach(function(t){L.push(item(t));});}
    if(soon.length){L.push("","Due in the next 7 days:");soon.forEach(function(t){L.push(item(t));});}
    L.push("","Full tracker: "+TRACKER_URL);
    var to={};all.forEach(function(t){if(stOf(t)!=="Done"){var e=t.ownerEmail||emailFor(t.owner);if(e)to[e.toLowerCase()]=e;}});
    openMail({taskId:null,title:"Email a team update",to:Object.keys(to).map(function(k){return to[k];}).join(", "),subject:"Team Tracker update — "+dstr,body:L.join("\n")});
  }
  function openMail(ctx){
    mailCtx=ctx;$("mailTitle").textContent=ctx.title;$("mTo").value=ctx.to||"";$("mBcc").value=ctx.bcc||"";$("mSub").value=ctx.subject;$("mBody").value=ctx.body;
    $("mFromNote").textContent=myEmail?(gmail?"Sends from your Gmail account, "+myEmail+".":"Opens in Gmail as "+myEmail+"."):"";
    $("mSend").hidden=!gmail;$("mSend").disabled=false;
    $("mGmail").className=gmail?"btn":"btn primary";
    mSay("");updateLinks();$("mail").showModal();($("mTo").value||$("mBcc").value?$("mBody"):$("mTo")).focus();
  }
  function updateLinks(){
    var enc=encodeURIComponent,to=recips(),bc=bccs(),su=$("mSub").value,bd=$("mBody").value;
    var base="https://mail.google.com/mail/"+(validEmail(myEmail)?"u/"+enc(myEmail)+"/":"")+"?view=cm&fs=1&tf=1";
    $("mGmail").href=base+"&to="+enc(to.join(","))+(bc.length?"&bcc="+enc(bc.join(",")):"")+"&su="+enc(su)+"&body="+enc(bd);
    $("mApp").href="mailto:"+to.map(enc).join(",")+"?"+(bc.length?"bcc="+bc.map(enc).join(",")+"&":"")+"subject="+enc(su)+"&body="+enc(bd);
  }
  ["mTo","mBcc","mSub","mBody"].forEach(function(id){$(id).addEventListener("input",function(){updateLinks();mSay("");});});
  function checkMail(){
    var to=recips(),bc=bccs(),bad=to.concat(bc).filter(function(s){return !validEmail(s);});
    if(!to.length&&!bc.length){mSay("Add at least one email address in To.",true);$("mTo").focus();return null;}
    if(bad.length){mSay("Check this address: "+bad[0],true);$("mTo").focus();return null;}
    return {to:to,bc:bc};
  }
  function afterSent(){
    var to=recips(),t=mailCtx&&mailCtx.taskId&&tasks[mailCtx.taskId];
    if(t&&to.length===1&&(t.owner||"").trim()&&t.ownerEmail!==to[0])save(t._id,{ownerEmail:to[0]});
    if(mailCtx&&mailCtx.clientIds)logReminders(mailCtx.clientIds,mailCtx.ym);
  }
  function beforeSend(ev,where){
    if(!checkMail()){ev.preventDefault();return;}
    updateLinks();afterSent();
    mSay(where==="gmail"?"Opened in Gmail. Check the email and press Send there.":"Opened in your mail app. Check the email and press Send there.");
  }
  $("mGmail").addEventListener("click",function(e){beforeSend(e,"gmail");});
  $("mApp").addEventListener("click",function(e){beforeSend(e,"app");});
  $("mSend").addEventListener("click",function(){
    if(!gmail)return;var r=checkMail();if(!r)return;
    var btn=$("mSend");btn.disabled=true;mSay("Sending…");
    gmail.send({to:r.to,bcc:r.bc,subject:$("mSub").value,body:$("mBody").value}).then(function(){
      afterSent();mSay("Sent.");setTimeout(function(){if(/^Sent/.test($("mStatus").textContent))$("mail").close();},1200);
    }).catch(function(e){
      var c=e&&e.code;
      mSay(c==="approval_required"||c==="needs_reauth"||c==="server_not_connected"?"Gmail isn’t connected for this session. Click Connect Google at the top, allow access, then press Send again.":"Couldn’t send: "+((e&&e.message)||"try again")+". You can use Open in Gmail instead.",true);
    }).then(function(){btn.disabled=false;});
  });
  $("mCopy").addEventListener("click",function(){
    var txt="Subject: "+$("mSub").value+"\n\n"+$("mBody").value;
    var p=navigator.clipboard&&navigator.clipboard.writeText?navigator.clipboard.writeText(txt):Promise.reject();
    p.then(function(){mSay("Copied. Paste it into any email.");}).catch(function(){$("mBody").select();mSay("Press Ctrl+C (or ⌘C) to copy the message.");});
  });
  $("mailAll").addEventListener("click",composeSummary);

  /* ---------- Accounting agents ---------- */
  var COA=[
    ["sales","Sales / revenue","income"],
    ["other_income","Other income (interest, refunds)","income"],
    ["cogs","Purchases & direct costs","expense"],
    ["salaries","Salaries & wages","expense"],
    ["rent","Rent","expense"],
    ["utilities","Utilities & telecom","expense"],
    ["software","Software & subscriptions","expense"],
    ["professional","Professional fees","expense"],
    ["marketing","Marketing & advertising","expense"],
    ["travel","Travel & meals","expense"],
    ["office","Office & supplies","expense"],
    ["bank_charges","Bank charges","expense"],
    ["interest_exp","Interest paid","expense"],
    ["taxes","Taxes & duties (GST, TDS, etc.)","expense"],
    ["other_exp","Other expenses","expense"],
    ["asset_purchase","Equipment & asset purchases","investing"],
    ["asset_sale","Asset sale proceeds","investing"],
    ["loan_in","Loans received","financing"],
    ["loan_repay","Loan repayments","financing"],
    ["capital","Owner capital introduced","financing"],
    ["drawings","Owner drawings / dividends","financing"],
    ["transfer","Transfer between own accounts","transfer"],
    ["uncat","Needs review","unknown"]
  ];
  var COAM={};COA.forEach(function(c){COAM[c[0]]={id:c[0],name:c[1],type:c[2]};});
  var COA_HELP=[
    "sales: money received from customers for goods or services",
    "other_income: interest credited, refunds received, cashback, other non-sales income",
    "cogs: stock, raw materials, subcontractors and other direct costs of what is sold",
    "salaries: salaries, wages, bonuses, staff reimbursements and welfare",
    "rent: office, shop or warehouse rent",
    "utilities: electricity, water, internet, phone and mobile bills",
    "software: SaaS, cloud, apps, domains and other subscriptions",
    "professional: accountants (CA), lawyers, consultants",
    "marketing: ads (Google, Meta, etc.), promotions, events",
    "travel: flights, hotels, cabs, fuel, meals, food delivery",
    "office: office supplies, repairs, courier, small equipment",
    "bank_charges: bank fees, card fees, SMS charges, bank penalties",
    "interest_exp: interest paid on loans, overdrafts or cards",
    "taxes: GST, TDS, advance tax, income tax, professional tax, government challans",
    "other_exp: any other business expense",
    "asset_purchase: laptops, machinery, vehicles, furniture and other long-lived assets",
    "asset_sale: money received from selling assets",
    "loan_in: loan or overdraft amounts received",
    "loan_repay: EMIs and loan principal repayments",
    "capital: money the owner(s) put into the business",
    "drawings: money the owner(s) take out for personal use, dividends",
    "transfer: moves between the business's own bank accounts, deposits or wallets",
    "uncat: you can't tell with reasonable confidence"
  ].join("\n");
  var ACCT_MIME=["application/pdf","application/vnd.google-apps.spreadsheet","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","text/csv","text/plain","application/vnd.google-apps.document"];
  var PART=400, sample=null, imgMax=0, fileArgs=false, acCtl=null, acFiles=[], acDrive=null, acTxLimit=300, books={}, booksUnsub=null, partUnsub=null, partQ={}, acArmed=null;
  var A={rows:[],meta:{},bookId:null,notes:"",notesStale:false};

  function acSay(m,err){var s=$("acStatus");s.textContent=m||"";s.className="status"+(err?" err":"");}
  function setStep(step,state,msg){var li=document.querySelector('#pipe li[data-step="'+step+'"]');if(!li)return;li.className=state||"";li.querySelector("em").textContent=msg||"";}
  function resetPipe(){["read","cat","fs","rev"].forEach(function(s){setStep(s,"","");});}
  function round2(n){return Math.round((+n||0)*100)/100;}
  function curOf(){return A.meta.currency||$("acCur").value||"INR";}
  function money(n){var c=curOf();n=round2(n);try{return new Intl.NumberFormat(c==="INR"?"en-IN":undefined,{style:"currency",currency:c,minimumFractionDigits:2,maximumFractionDigits:2}).format(n);}catch(e){return c+" "+n.toFixed(2);}}
  function acc(n){return Math.abs(n)<0.005?"—":(n<0?"("+money(-n)+")":money(n));}
  function fmtD(s){var d=parseDue(s);return d&&!isNaN(d)?d.toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric"}):(s||"");}
  function bookName(){var m=A.meta;return ($("acBiz").value.trim()||m.bank||"Bank statement")+(m.period_start?" · "+fmtD(m.period_start)+" – "+fmtD(m.period_end):"");}
  function chunkText(t,max){var lines=String(t).split(/\r?\n/),out=[],cur="";lines.forEach(function(l){if(cur.length+l.length+1>max&&cur){out.push(cur);cur="";}cur+=l+"\n";});if(cur.trim())out.push(cur);return out;}
  function num(v){if(typeof v==="number")return v;var s=String(v==null?"":v).replace(/[^\d.\-]/g,"");return s?parseFloat(s):NaN;}

  /* reading sources */
  function utf8(u8){return new TextDecoder().decode(u8);}
  function b64ToBytes(s){var bin=atob(String(s).replace(/\s+/g,"")),u=new Uint8Array(bin.length);for(var i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);return u;}
  function bytesFromResult(r){
    var p=r&&r.payload,found=null;
    if(p&&typeof p==="object")["content","base64Content","data","blob"].forEach(function(k){if(!found&&typeof p[k]==="string")found=b64ToBytes(p[k]);});
    ((r&&r.content)||[]).forEach(function(b){if(found||!b)return;var res=b.resource||b;
      if(typeof res.blob==="string")found=b64ToBytes(res.blob);
      else if(b.type==="resource"&&typeof res.text==="string")found=new TextEncoder().encode(res.text);
      else if(b.type!=="text"&&typeof b.data==="string")found=b64ToBytes(b.data);});
    if(!found)throw {code:"no_bytes"};
    return found;
  }
  function fileContentOf(r){var p=(r&&r.payload)||{};return typeof p==="string"?p:(p.fileContent||"");}
  function driveErr(e){return e&&e.code==="drive"?e:{code:"drive",e:e};}
  function dl(id,exp){var input={fileId:id};if(exp)input.exportMimeType=exp;return mcp.callTool(DRIVE,"download_file_content",input).then(bytesFromResult);}
  function readDrive(id){return mcp.callTool(DRIVE,"read_file_content",{fileId:id}).then(fileContentOf);}
  function bufOf(u8){return u8.buffer.slice(u8.byteOffset,u8.byteOffset+u8.byteLength);}
  function driveToSource(f){
    var m=f.mimeType||"",id=f.id,p;
    if(m==="application/vnd.google-apps.spreadsheet")p=dl(id,"text/csv").then(function(b){return {text:utf8(b)};});
    else if(/^text\//.test(m))p=dl(id).then(function(b){return {text:utf8(b)};});
    else if(/spreadsheetml/.test(m))p=dl(id).then(function(b){return xlsxToText(bufOf(b));}).then(function(t){return {text:t};});
    else if(m==="application/pdf")return dl(id).then(function(b){return {pdf:new Blob([b],{type:"application/pdf"})};}).catch(function(e){throw driveErr(e);});
    else if(/^image\//.test(m))return dl(id).then(function(b){return {image:new Blob([b],{type:m})};}).catch(function(e){throw driveErr(e);});
    else return readDrive(id).then(function(t){return {text:t};}).catch(function(e){throw driveErr(e);});
    return p.catch(function(){return readDrive(id).then(function(t){return {text:t};});}).catch(function(e){throw driveErr(e);});
  }
  function colIdx(ref){var m=/^([A-Z]+)/.exec(ref);if(!m)return -1;var n=0;for(var i=0;i<m[1].length;i++)n=n*26+(m[1].charCodeAt(i)-64);return n-1;}
  function xlsxToText(buf){
    if(typeof DecompressionStream==="undefined")return Promise.reject({code:"xlsx"});
    var dv=new DataView(buf),u8=new Uint8Array(buf),i,files={},td=new TextDecoder();
    for(i=u8.length-22;i>=0;i--)if(dv.getUint32(i,true)===0x06054b50)break;
    if(i<0)return Promise.reject({code:"xlsx"});
    var n=dv.getUint16(i+10,true),off=dv.getUint32(i+16,true);
    for(var k=0;k<n;k++){if(dv.getUint32(off,true)!==0x02014b50)break;
      var comp=dv.getUint16(off+10,true),cs=dv.getUint32(off+20,true),nl=dv.getUint16(off+28,true),el2=dv.getUint16(off+30,true),cl=dv.getUint16(off+32,true),lho=dv.getUint32(off+42,true);
      files[td.decode(u8.subarray(off+46,off+46+nl))]={comp:comp,cs:cs,lho:lho};off+=46+nl+el2+cl;}
    function read(name){var e=files[name];if(!e)return Promise.resolve("");
      var s=e.lho+30+dv.getUint16(e.lho+26,true)+dv.getUint16(e.lho+28,true),data=u8.subarray(s,s+e.cs);
      if(e.comp===0)return Promise.resolve(td.decode(data));
      return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();}
    var sheets=Object.keys(files).filter(function(f){return /^xl\/worksheets\/sheet\d+\.xml$/.test(f);})
      .sort(function(a,b){return parseInt(a.replace(/\D/g,""),10)-parseInt(b.replace(/\D/g,""),10);});
    if(!sheets.length)return Promise.reject({code:"xlsx"});
    return read("xl/sharedStrings.xml").then(function(ssx){
      var ss=[];if(ssx){var d=new DOMParser().parseFromString(ssx,"application/xml");Array.prototype.forEach.call(d.getElementsByTagName("si"),function(si){ss.push(si.textContent);});}
      return Promise.all(sheets.map(read)).then(function(xs){
        return xs.map(function(x,si){var d=new DOMParser().parseFromString(x,"application/xml"),lines=[];
          Array.prototype.forEach.call(d.getElementsByTagName("row"),function(row){var cells=[];
            Array.prototype.forEach.call(row.getElementsByTagName("c"),function(c){var t=c.getAttribute("t"),v=c.getElementsByTagName("v")[0],val="";
              if(t==="s"&&v)val=ss[+v.textContent]||"";else if(t==="inlineStr")val=c.textContent;else if(v)val=v.textContent;
              val=String(val).replace(/\s+/g," ").trim();var col=colIdx(c.getAttribute("r")||"");
              if(col>=0){while(cells.length<col)cells.push("");cells[col]=val;}else cells.push(val);});
            if(cells.some(function(c){return c;}))lines.push(cells.join(" | "));});
          return (sheets.length>1?"Sheet "+(si+1)+"\n":"")+lines.join("\n");}).join("\n\n");});
    }).catch(function(e){throw e&&e.code?e:{code:"xlsx"};});
  }
  function pdfSource(f){
    if(f.size>30*1024*1024)return Promise.reject({code:"too_big",name:f.name});
    return Promise.resolve({pdf:f});
  }
  function fileToSource(f){
    var ext=extOf(f.name),t=f.type||"";
    if(/^image\//.test(t))return Promise.resolve({image:f});
    if(ext==="csv"||ext==="txt"||ext==="tsv"||t==="text/csv"||t==="text/plain")return f.text().then(function(x){return {text:x};});
    if(ext==="xlsx")return f.arrayBuffer().then(xlsxToText).then(function(x){return {text:x};});
    if(ext==="xls")return Promise.reject({code:"xls",name:f.name});
    if(ext==="pdf"||t==="application/pdf")return pdfSource(f);
    return Promise.reject({code:"type",name:f.name});
  }
  function gatherSources(){
    var src={texts:[],images:[],pdfs:[]};
    function add(s,name){if(s.text&&s.text.trim())src.texts.push({name:name,text:s.text});if(s.image)src.images.push(s.image);if(s.pdf)src.pdfs.push({name:name,blob:s.pdf});}
    var jobs=acFiles.map(function(f){return function(){acSay("Opening “"+f.name+"”…");return fileToSource(f).then(function(s){add(s,f.name);});};});
    if(acDrive){var d=acDrive;jobs.push(function(){acSay("Opening “"+d.title+"” from Google Drive…");return driveToSource(d).then(function(s){add(s,d.title);});});}
    var pasted=$("acPaste").value.trim();
    return jobs.reduce(function(pr,j){return pr.then(j);},Promise.resolve()).then(function(){if(pasted)src.texts.push({name:"Pasted text",text:pasted});return src;});
  }

  /* agent 1: Reader */
  var READ_RULES=[
    "Rules:",
    "- Extract EVERY transaction. Skip column headers, page headers and footers, and totals or summary lines, but do read the opening and closing balance if they are shown.",
    "- date: YYYY-MM-DD. Indian and most non-US statements write the day first (05/04/2026 is 5 April 2026) unless the statement clearly uses another order. Numbers like 46113 in a date column are Excel serial dates (days since 1899-12-30).",
    "- amount: positive for money IN (credit, deposit), negative for money OUT (debit, withdrawal). Use the debit and credit columns or Dr/Cr markers to decide the sign.",
    "- balance: the running balance after the transaction if shown (negative if marked Dr or overdrawn), else null.",
    "- description: the narration, at most 80 characters, keeping names, UPI/NEFT details and references that help a bookkeeper. Mask account numbers except the last 4 digits.",
    "Reply with only JSON in exactly this shape:",
    '{"bank":"","account":"","currency":"ISO code or empty","period_start":"YYYY-MM-DD or empty","period_end":"YYYY-MM-DD or empty","opening_balance":null,"closing_balance":null,"tx":[["2026-04-01","NEFT from Acme Ltd",125000,342000.5]]}',
    "Each tx item is [date, description, amount, balance]."
  ].join("\n");
  function readerAgent(src,signal){
    var jobs=[];
    src.texts.forEach(function(t){var parts=chunkText(t.text,14000);parts.forEach(function(c,i){jobs.push({text:c,label:t.name+(parts.length>1?", part "+(i+1)+" of "+parts.length:"")});});});
    src.pdfs.forEach(function(p){jobs.push({pdf:p.blob,label:p.name});});
    if(src.images.length){if(!imgMax)return Promise.reject({code:"no_images"});for(var i=0;i<src.images.length;i+=imgMax)jobs.push({images:src.images.slice(i,i+imgMax)});}
    var rows=[],meta={};
    return jobs.reduce(function(pr,j,k){return pr.then(function(){
      setStep("read","active","Reading "+(k+1)+" of "+jobs.length+"…");
      var prompt="You are the Reader agent on an accounting team. "+(j.images?"The attached images are pages of a bank statement, in order.":j.pdf?"The attached PDF is a bank statement ("+j.label+").":"Below is text extracted from a bank statement ("+j.label+"). Columns may be separated by | or commas.")+"\n\n"+READ_RULES+(j.text?"\n\nStatement text:\n<<<\n"+j.text+"\n>>>":"");
      var opts={signal:signal,modelTier:"default"};if(j.images)opts.images=j.images;if(j.pdf)opts.documents=[j.pdf];
      return sample.json(prompt,opts).then(function(res){mergeRead(res,rows,meta);});
    });},Promise.resolve()).then(function(){return finishRead(rows,meta);});
  }
  function mergeRead(res,rows,meta){
    if(!res||typeof res!=="object")return;
    ["bank","account","currency","period_start"].forEach(function(k){if(!meta[k]&&typeof res[k]==="string"&&res[k].trim())meta[k]=res[k].trim().slice(0,80);});
    if(typeof res.period_end==="string"&&res.period_end.trim())meta.period_end=res.period_end.trim().slice(0,10);
    if(meta.opening==null&&res.opening_balance!=null&&isFinite(num(res.opening_balance)))meta.opening=num(res.opening_balance);
    if(res.closing_balance!=null&&isFinite(num(res.closing_balance)))meta.closing=num(res.closing_balance);
    (Array.isArray(res.tx)?res.tx:[]).forEach(function(t){
      if(!Array.isArray(t))return;var amt=num(t[2]);if(!isFinite(amt)||amt===0)return;
      var bal=(t[3]==null||t[3]==="")?null:num(t[3]);
      rows.push({d:String(t[0]||"").slice(0,10),desc:String(t[1]||"").slice(0,120),amt:round2(amt),bal:bal!=null&&isFinite(bal)?bal:null,cat:"uncat"});});
  }
  function finishRead(rows,meta){
    if(rows.length>1&&rows[0].d>rows[rows.length-1].d)rows.reverse();
    rows.forEach(function(r,i){r.i=i;});
    rows.sort(function(a,b){return a.d<b.d?-1:a.d>b.d?1:a.i-b.i;});
    rows.forEach(function(r){delete r.i;});
    var sum=rows.reduce(function(s,r){return s+r.amt;},0);
    if(meta.opening==null&&rows.length&&rows[0].bal!=null)meta.opening=round2(rows[0].bal-rows[0].amt);
    if(meta.closing==null&&rows.length&&rows[rows.length-1].bal!=null)meta.closing=rows[rows.length-1].bal;
    if(meta.opening==null&&meta.closing!=null)meta.opening=round2(meta.closing-sum);
    if(meta.opening==null){meta.opening=0;meta.assumedOpening=true;}
    if(!meta.period_start&&rows.length)meta.period_start=rows[0].d;
    if(!meta.period_end&&rows.length)meta.period_end=rows[rows.length-1].d;
    if(meta.currency&&!/^[A-Z]{3}$/.test(meta.currency))meta.currency="";
    if(!meta.currency)meta.currency=$("acCur").value;
    return {rows:rows,meta:meta};
  }

  /* agent 2: Bookkeeper */
  function bookkeeper(signal){
    var biz=$("acBiz").value.trim(),B=120,starts=[];
    for(var i=0;i<A.rows.length;i+=B)starts.push(i);
    return starts.reduce(function(pr,start){return pr.then(function(){
      setStep("cat","active","Sorting "+Math.min(start+B,A.rows.length)+" of "+A.rows.length+"…");
      var lines=A.rows.slice(start,start+B).map(function(r,j){return (start+j)+" | "+r.d+" | "+(r.amt>0?"+":"")+r.amt+" | "+r.desc;}).join("\n");
      var prompt="You are the Bookkeeper agent on an accounting team. Classify each bank transaction of "+(biz?"the business “"+biz+"”":"a small business")+" into exactly one account code from this chart of accounts:\n"+COA_HELP+
        "\n\nPositive amounts are money in; negative amounts are money out. Use what you know about Indian and international bank narrations (UPI, NEFT, IMPS, RTGS, NACH, ACH, POS, ATM, CHQ). Use uncat for credit card bill payments, ATM cash withdrawals, and anything you can't tell with reasonable confidence, rather than guessing."+
        "\n\nReply with only a JSON array with one item per transaction, in the same order: [index, \"code\"]. Example: [[0,\"sales\"],[1,\"bank_charges\"]]\n\nTransactions (index | date | amount | description):\n"+lines;
      return sample.json(prompt,{signal:signal,modelTier:"default"}).then(function(arr){
        (Array.isArray(arr)?arr:[]).forEach(function(x){if(!Array.isArray(x))return;var i=+x[0],c=String(x[1]||"");if(A.rows[i]&&i>=start&&i<start+B)A.rows[i].cat=COAM[c]?c:"uncat";});});
    });},Promise.resolve());
  }

  /* agent 3: Accountant (calculated here, not by Claude) */
  function computeFS(){
    var by={};COA.forEach(function(c){by[c[0]]=0;});
    A.rows.forEach(function(r){by[COAM[r.cat]?r.cat:"uncat"]+=r.amt;});
    var inc=[],exp=[],ti=0,te=0;
    COA.forEach(function(c){var v=by[c[0]];if(Math.abs(v)<0.005)return;if(c[2]==="income"){inc.push([c[1],v]);ti+=v;}else if(c[2]==="expense"){exp.push([c[1],-v]);te+=-v;}});
    var profit=ti-te,invest=by.asset_purchase+by.asset_sale,fin=by.loan_in+by.loan_repay+by.capital+by.drawings,tr=by.transfer,un=by.uncat;
    var open=+A.meta.opening||0,net=profit+invest+fin+tr+un,close=open+net,stated=A.meta.closing==null?null:+A.meta.closing;
    return {by:by,inc:inc,exp:exp,ti:ti,te:te,profit:profit,invest:invest,fin:fin,tr:tr,un:un,open:open,net:net,close:close,stated:stated,
      diff:stated==null?null:round2(stated-close),fixed:-invest,loans:by.loan_in+by.loan_repay,capital:by.capital,drawings:by.drawings};
  }
  function keep(r){return r[2]==="h"||r[2]==="t"||r[1]==null||Math.abs(r[1])>=0.005;}
  function fsRows(F){
    var by=F.by,pl=[["Income",null,"h"]];F.inc.forEach(function(x){pl.push([x[0],x[1]]);});pl.push(["Total income",F.ti,"t"],["Expenses",null,"h"]);
    F.exp.forEach(function(x){pl.push([x[0],x[1]]);});pl.push(["Total expenses",F.te,"t"],[F.profit>=0?"Net profit for the period":"Net loss for the period",F.profit,"t"]);
    var cf=[["Operating activities",null,"h"],["Cash received from income",F.ti],["Cash paid for expenses",-F.te],["Net cash from operations",F.profit,"t"],
      ["Investing activities",null,"h"],["Purchase of equipment & assets",by.asset_purchase],["Proceeds from sale of assets",by.asset_sale],["Net cash from investing",F.invest,"t"],
      ["Financing activities",null,"h"],["Loans received",by.loan_in],["Loan repayments",by.loan_repay],["Capital introduced",by.capital],["Drawings / dividends",by.drawings],["Net cash from financing",F.fin,"t"]];
    if(Math.abs(F.tr)>=0.005||Math.abs(F.un)>=0.005){cf.push(["Other",null,"h"],["Transfers to/from own accounts",F.tr]);if(Math.abs(F.un)>=0.005)cf.push(["Unclassified (needs review)",F.un,"warn"]);}
    cf.push(["Net change in cash",F.net,"t"],["Opening bank balance",F.open],["Closing bank balance (calculated)",F.close,"t"]);
    if(F.stated!=null){cf.push(["Closing balance per statement",F.stated]);if(Math.abs(F.diff)>=0.01)cf.push(["Difference: check for missed lines",F.diff,"warn"]);}
    var ta=F.close-F.tr+F.fixed,tl=F.loans+F.un,te=F.open+F.capital+F.drawings+F.profit;
    var bs=[["Assets",null,"h"],["Cash at bank",F.close],["Net funds moved to own accounts",-F.tr],["Equipment & assets (at cost)",F.fixed],["Total assets",ta,"t"],
      ["Liabilities",null,"h"],["Loans",F.loans],["Unclassified items (needs review)",F.un,"warn"],["Total liabilities",tl,"t"],
      ["Equity",null,"h"],["Opening balance brought forward",F.open],["Capital introduced",F.capital],["Drawings / dividends",F.drawings],["Profit for the period",F.profit],["Total equity",te,"t"],
      ["Total liabilities & equity",tl+te,"t"]];
    return [{title:"Income statement",rows:pl},{title:"Cash flow statement",rows:cf},{title:"Balance sheet at "+(A.meta.period_end?fmtD(A.meta.period_end):"period end"),rows:bs}];
  }

  /* agent 4: Reviewer */
  function reviewer(signal){
    var F=computeFS(),unc=A.rows.filter(function(r){return r.cat==="uncat";}),big=A.rows.slice().sort(function(a,b){return Math.abs(b.amt)-Math.abs(a.amt);}).slice(0,12);
    var L=["Business: "+($("acBiz").value.trim()||"not given"),"Currency: "+curOf(),"Period: "+(A.meta.period_start||"?")+" to "+(A.meta.period_end||"?"),"Transactions: "+A.rows.length,
      "Opening balance: "+round2(F.open)+(A.meta.assumedOpening?" (not shown on the statement, taken as 0)":""),"Closing balance (calculated): "+round2(F.close),
      "Closing balance per statement: "+(F.stated==null?"not shown":round2(F.stated)),"Total income: "+round2(F.ti),"Total expenses: "+round2(F.te),"Net profit: "+round2(F.profit),
      "Investing cash flow: "+round2(F.invest),"Financing cash flow: "+round2(F.fin),"Transfers to/from own accounts (net): "+round2(F.tr),
      "Unclassified: "+unc.length+" transactions, net "+round2(F.un),"","Totals by account (positive = money in):"];
    COA.forEach(function(c){var v=F.by[c[0]];if(Math.abs(v)>=0.005)L.push("- "+c[1]+": "+round2(v));});
    L.push("","Largest transactions:");big.forEach(function(r){L.push("- "+r.d+" | "+r.amt+" | "+COAM[r.cat].name+" | "+r.desc);});
    if(unc.length){L.push("","Some unclassified transactions:");unc.slice(0,15).forEach(function(r){L.push("- "+r.d+" | "+r.amt+" | "+r.desc);});}
    var prompt="You are the Reviewer agent on an accounting team. A bookkeeper has turned a bank statement into cash-basis financial statements. Review the figures below and write notes for the business owner and their accountant.\n\n"+
      "Write 5 to 8 short bullet points, each line starting with \"- \". Plain text only, no headings or bold. Cover: what the period looks like overall; the biggest income and expense drivers; anything that doesn't add up (including any gap between the calculated and stated closing balance); items to confirm (unclassified lines, unusually large or round amounts, possible personal spending, GST/TDS treatment, credit card payments or cash withdrawals); and what these statements can't show (accruals, unpaid invoices or bills, depreciation, stock, other bank accounts). Use only the numbers given and don't invent any.\n\n"+L.join("\n");
    var box=$("acNotes");box.textContent="Thinking…";
    return sample(prompt,{signal:signal,modelTier:"default",cache:false,onText:function(u){box.textContent=u.text;}}).then(function(r){
      A.notes=r.text;A.notesStale=false;renderHead();
      if(A.bookId&&db)db.doc("books/"+A.bookId).update({notes:A.notes,updatedBy:myId||null,updatedAt:Date.now()}).catch(function(){});
    });
  }

  /* run */
  function acErrMsg(e){var c=e&&e.code;
    if(c==="drive")return mcpMsg(e.e);
    if(c==="cancelled")return "Stopped.";
    if(c==="pdf_no_drive")return "To read a PDF, the agents first save it to your Google Drive, and that isn’t available here. Connect Google Drive, or upload a CSV or Excel export, screenshots of the pages, or paste the text.";
    if(c==="xls")return "“"+e.name+"” is an old Excel (.xls) file. Save it as .xlsx or CSV and upload that.";
    if(c==="xlsx")return "Couldn’t open that Excel file. Save it as CSV and try again.";
    if(c==="type")return "“"+e.name+"” isn’t a supported file. Use PDF, Excel (.xlsx), CSV or images.";
    if(c==="too_big")return "“"+e.name+"” is larger than 30 MB. Split it into shorter periods or export a CSV.";
    if(c==="no_images")return "This view can’t send images to Claude. Upload a PDF, CSV or Excel file instead.";
    if(c==="empty")return "The statement came through empty. If it’s a scanned PDF, upload photos or screenshots of the pages instead.";
    if(c==="no_tx")return "The Reader didn’t find any transactions. Check it’s a bank statement, or try a CSV or Excel export.";
    if(c==="not_granted"||c==="sampling_disabled"||c==="not_declared")return "The Claude service refused the request. Check that your account is on the allowed list and the Worker is set up (README, step 6).";
    if(c==="rate_limited")return e.reason==="usage_limit"?"You’ve reached your Claude usage limit. Try again later.":"Too many requests just now. Wait a minute and try again.";
    if(c==="prompt_too_large")return "Part of the statement is too long. Split the file into shorter periods.";
    if(c==="invalid_json")return "An agent’s answer couldn’t be read. Try again, or upload a CSV or Excel export.";
    if(c==="image_rejected")return "One of the images couldn’t be used. Try a clearer PNG or JPEG.";
    if(c==="refused")return "Claude declined to process this file.";
    if(c==="session_expired")return "Your session expired. Reload the page and sign in again.";
    return "Something went wrong. Try again.";}
  function setRunning(on){$("acRun").disabled=on;$("acStop").hidden=!on;["acFile","acLink","acLinkGo","acBrowse","acPaste"].forEach(function(id){$(id).disabled=on;});}
  function acRun(){
    if(!sample){acSay("The accounting agents aren’t set up: add claudeProxyUrl to config.js (see README.md).",true);return;}
    if(!acFiles.length&&!acDrive&&!$("acPaste").value.trim()){acSay("Add a bank statement first: upload a file, use a Google Drive link, or paste the text.",true);return;}
    var ctl=new AbortController(),step="read";acCtl=ctl;setRunning(true);resetPipe();acSay("");
    setStep("read","active","Opening the statement…");
    gatherSources().then(function(src){
      if(!src.texts.length&&!src.images.length&&!src.pdfs.length)throw {code:"empty"};
      acSay("");return readerAgent(src,ctl.signal);
    }).then(function(res){
      if(!res.rows.length)throw {code:"no_tx"};
      if(partUnsub){partUnsub();partUnsub=null;}
      A={rows:res.rows,meta:res.meta,bookId:null,notes:"",notesStale:false};
      setStep("read","done",A.rows.length+" transactions found");step="cat";
      return bookkeeper(ctl.signal);
    }).then(function(){
      var unc=A.rows.filter(function(r){return r.cat==="uncat";}).length;
      setStep("cat","done",unc?unc+" need review":"All sorted");step="fs";setStep("fs","active","Building…");
      renderAcct();setStep("fs","done","3 statements ready");step="rev";setStep("rev","active","Checking…");
      return reviewer(ctl.signal);
    }).then(function(){
      setStep("rev","done","Notes ready");acSay("Done. Check anything marked Needs review, then save it for the team.");
      $("acOut").scrollIntoView({behavior:"smooth",block:"start"});
    }).catch(function(e){
      setStep(step,"fail",e&&e.code==="cancelled"?"Stopped":"Didn’t finish");
      if(step==="rev")$("acNotes").textContent=(e&&e.text)||"";
      acSay(acErrMsg(e),!(e&&e.code==="cancelled"));
      if(A.rows.length&&step!=="read")renderAcct();
    }).then(function(){setRunning(false);acCtl=null;});
  }

  /* render */
  function fsTable(box,rows){var t=el("table",{"class":"fs"}),tb=el("tbody");
    rows.filter(keep).forEach(function(r){var tr=el("tr",r[2]?{"class":r[2]}:null);tr.appendChild(el("td",null,r[0]));tr.appendChild(el("td",{"class":"n"},r[1]==null?"":acc(r[1])));tb.appendChild(tr);});
    t.appendChild(tb);box.appendChild(t);}
  function renderFS(){var secs=fsRows(computeFS());[$("fsPL"),$("fsCF"),$("fsBS")].forEach(function(b,i){b.textContent="";b.appendChild(el("h2",null,secs[i].title));fsTable(b,secs[i].rows);});}
  function renderHead(){
    if(!A.rows.length)return;
    var m=A.meta,unc=A.rows.filter(function(r){return r.cat==="uncat";}).length,bits=[A.rows.length+" transactions"];
    if(m.bank)bits.push(m.bank);if(m.account)bits.push(m.account);bits.push(curOf());
    $("acTitle").textContent=bookName();$("acSub").textContent=bits.join(" · ");
    var ws=[];
    if(unc)ws.push(unc+" transaction"+(unc===1?" needs":"s need")+" an account. Pick one in the table below.");
    if(m.assumedOpening)ws.push("The statement didn’t show an opening balance, so it’s taken as zero.");
    var F=computeFS();if(F.diff!=null&&Math.abs(F.diff)>=0.01)ws.push("The calculated closing balance is "+acc(F.diff)+" away from the statement’s, so some lines may have been missed.");
    if(A.notesStale)ws.push("Accounts have changed since the review.");
    $("acWarn").textContent=ws.join(" ");$("acWarn").hidden=!ws.length;
    $("acReview").hidden=!(A.notesStale||!A.notes)||!sample;
    $("acSave").textContent=A.bookId?"Saved for the team ✓":"Save for the team";$("acSave").disabled=!!A.bookId;
  }
  function renderTx(){
    var tb=$("acTx"),q=$("acTxQ").value.trim().toLowerCase(),f=$("acTxF").value;tb.textContent="";
    var idx=[];A.rows.forEach(function(r,i){if(f&&r.cat!==f)return;if(q&&(r.desc+" "+r.d).toLowerCase().indexOf(q)<0)return;idx.push(i);});
    idx.slice(0,acTxLimit).forEach(function(i){var r=A.rows[i],tr=el("tr",r.cat==="uncat"?{"class":"unc"}:null);
      tr.appendChild(el("td",null,r.d));tr.appendChild(el("td",null,r.desc));
      tr.appendChild(el("td",{"class":"n in"},r.amt>0?money(r.amt):""));tr.appendChild(el("td",{"class":"n"},r.amt<0?money(-r.amt):""));
      var td=el("td"),s=el("select",{"aria-label":"Account for "+r.desc});COA.forEach(function(c){s.appendChild(el("option",{value:c[0]},c[1]));});s.value=r.cat;
      s.addEventListener("change",function(){setCat(i,s.value);});td.appendChild(s);tr.appendChild(td);tb.appendChild(tr);});
    var more=idx.length-acTxLimit;$("acMore").hidden=more<=0;$("acMore").textContent="Show "+Math.min(more,300)+" more";
    $("acTxCount").textContent=idx.length===A.rows.length?A.rows.length+" transactions":idx.length+" of "+A.rows.length+" transactions";
  }
  function renderAcct(){
    $("acOut").hidden=!A.rows.length;if(!A.rows.length)return;
    renderHead();renderFS();$("acNotes").textContent=A.notes||"The Reviewer’s notes appear here.";renderTx();renderSaved();
  }
  function setCat(i,c){var r=A.rows[i];if(!r||r.cat===c)return;r.cat=COAM[c]?c:"uncat";if(A.notes)A.notesStale=true;renderHead();renderFS();renderTx();if(A.bookId)savePart(Math.floor(i/PART));}

  /* saving & sharing */
  function partRows(k){return A.rows.slice(k*PART,(k+1)*PART).map(function(r){return [r.d,r.desc,r.amt,r.bal,r.cat];});}
  function bookMeta(){var m=A.meta;return {name:bookName(),biz:$("acBiz").value.trim(),bank:m.bank||"",account:m.account||"",currency:curOf(),periodStart:m.period_start||"",periodEnd:m.period_end||"",
    opening:+m.opening||0,closing:m.closing==null?null:+m.closing,assumedOpening:!!m.assumedOpening,notes:A.notes||"",count:A.rows.length,parts:Math.ceil(A.rows.length/PART)};}
  function saveBook(){
    if(!db||!A.rows.length){acSay("Still connecting. Try again in a moment.",true);return;}
    var isNew=!A.bookId,id=A.bookId||("b"+Date.now().toString(36)+Math.random().toString(36).slice(2,7)),meta=bookMeta();
    meta.updatedBy=myId||null;meta.updatedAt=Date.now();if(isNew){meta.createdBy=myId||null;meta.createdAt=Date.now();}
    $("acSave").disabled=true;acSay("Saving…");
    var p=isNew?db.doc("books/"+id).set(meta):db.doc("books/"+id).update(meta);
    for(var k=0;k<meta.parts;k++)(function(k){p=p.then(function(){return db.doc("books/"+id+"/parts/p"+k).set({rows:partRows(k)});});})(k);
    p.then(function(){A.bookId=id;acSay("Saved. Everyone with access to this tracker can open it under Saved statements, and changes to accounts save automatically.");watchParts(id);renderHead();renderSaved();})
     .catch(function(e){$("acSave").disabled=false;acSay(e&&e.code==="invalid_argument"?"Your account can’t save here. Ask the admin to add you.":(e&&e.code==="quota_exceeded"?"The tracker’s storage is full. Delete an old saved statement and try again.":"Couldn’t save. Try again."),true);});
  }
  function savePart(k){if(!db||!A.bookId)return;var path="books/"+A.bookId+"/parts/p"+k,rows=partRows(k);
    partQ[path]=(partQ[path]||Promise.resolve()).then(function(){return db.doc(path).set({rows:rows});}).catch(function(){acSay("That change didn’t save. Try again.",true);});}
  function watchParts(id){
    if(partUnsub){partUnsub();partUnsub=null;}if(!db)return;
    partUnsub=db.collection("books/"+id+"/parts").onSnapshot(function(snap){
      if(A.bookId!==id)return;
      var docs=snap.docs.slice().sort(function(a,b){return parseInt(a.id.slice(1),10)-parseInt(b.id.slice(1),10);}),rows=[];
      docs.forEach(function(d){((d.data()||{}).rows||[]).forEach(function(r){rows.push({d:String(r[0]||""),desc:String(r[1]||""),amt:+r[2]||0,bal:r[3]==null?null:+r[3],cat:COAM[r[4]]?r[4]:"uncat"});});});
      var b=books[id];if(b&&b.count&&rows.length<b.count)return;
      var ae=document.activeElement;if(ae&&ae.tagName==="SELECT"&&$("acTx").contains(ae)&&snap.metadata.hasPendingWrites)return;
      A.rows=rows;if(/^Opening /.test($("acStatus").textContent))acSay("");renderAcct();
    },function(){acSay("Couldn’t load that statement. Try again.",true);});
  }
  function watchBooks(){
    if(booksUnsub||!db)return;
    booksUnsub=db.collection("books").onSnapshot(function(snap){
      var next={};snap.docs.forEach(function(d){var v={},x=d.data()||{};for(var k in x)v[k]=x[k];next[d.id]=v;});books=next;
      if(A.bookId&&books[A.bookId]&&!acCtl){var b=books[A.bookId];if((b.notes||"")!==(A.notes||"")){A.notes=b.notes||"";A.notesStale=false;if(A.rows.length){$("acNotes").textContent=A.notes||"The Reviewer’s notes appear here.";renderHead();}}}
      if(A.bookId&&!books[A.bookId]&&!snap.metadata.fromCache){A.bookId=null;if(partUnsub){partUnsub();partUnsub=null;}renderHead();}
      wantProfiles();renderSaved();
    },function(){});
  }
  function openBook(id){var b=books[id];if(!b||!db)return;
    acSay("Opening “"+(b.name||"statement")+"”…");
    A={rows:[],meta:{bank:b.bank,account:b.account,currency:b.currency,period_start:b.periodStart,period_end:b.periodEnd,opening:b.opening,closing:b.closing,assumedOpening:b.assumedOpening},bookId:id,notes:b.notes||"",notesStale:false};
    $("acBiz").value=b.biz||"";resetPipe();watchParts(id);renderSaved();
  }
  function delBook(id){var b=books[id];if(!b||!db)return;
    if(acArmed!==id){acArmed=id;acSay("Click × again to delete “"+(b.name||"this statement")+"” for everyone.");setTimeout(function(){if(acArmed===id){acArmed=null;acSay("");}},4000);return;}
    acArmed=null;var p=Promise.resolve();
    for(var k=0;k<(b.parts||0);k++)(function(k){p=p.then(function(){return db.doc("books/"+id+"/parts/p"+k).delete();});})(k);
    p.then(function(){return db.doc("books/"+id).delete();}).then(function(){
      if(A.bookId===id){A.bookId=null;if(partUnsub){partUnsub();partUnsub=null;}renderHead();}acSay("Deleted.");
    }).catch(function(){acSay("Couldn’t delete that. Try again.",true);});
  }
  function renderSaved(){
    var ul=$("acSaved");ul.textContent="";
    var ids=Object.keys(books).sort(function(a,b){return (books[b].updatedAt||0)-(books[a].updatedAt||0);});
    $("acSavedEmpty").hidden=ids.length>0;
    ids.forEach(function(id){var b=books[id],li=el("li"),left=el("div");
      left.appendChild(el("b",null,b.name||"Bank statement"));
      left.appendChild(el("div",{"class":"by"},(b.count||0)+" transactions"+(b.updatedBy&&user?" · saved by "+(b.updatedBy===myId?"you":nameOf(b.updatedBy)):"")+(b.updatedAt?" · "+ago(b.updatedAt):"")));
      var r=el("div",{"class":"rowacts"}),o=el("button",{type:"button"},A.bookId===id?"Open":"Open");
      o.disabled=A.bookId===id&&A.rows.length>0;o.addEventListener("click",function(){openBook(id);});
      var x=el("button",{type:"button","class":"del acw",title:"Delete for everyone","aria-label":"Delete "+(b.name||"statement")},"×");x.addEventListener("click",function(){delBook(id);});
      r.appendChild(o);r.appendChild(x);li.appendChild(left);li.appendChild(r);ul.appendChild(li);});
  }

  /* export */
  function csvCell(v){v=v==null?"":String(v);return /[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v;}
  function downloadFS(){
    if(!downloads){acSay("Downloading isn’t available in this browser.",true);return;}
    var out=[];function add(a){out.push(a.map(csvCell).join(","));}
    add([bookName()]);add(["Currency",curOf()]);add([]);
    fsRows(computeFS()).forEach(function(sec){add([sec.title]);sec.rows.filter(keep).forEach(function(r){add([r[0],r[1]==null?"":round2(r[1])]);});add([]);});
    add(["Transactions"]);add(["Date","Description","Money in","Money out","Balance","Account"]);
    A.rows.forEach(function(r){add([r.d,r.desc,r.amt>0?r.amt:"",r.amt<0?-r.amt:"",r.bal==null?"":r.bal,COAM[r.cat].name]);});
    if(A.notes){add([]);add(["Reviewer notes"]);A.notes.split("\n").forEach(function(l){if(l.trim())add([l.trim()]);});}
    var fn=(bookName().replace(/[^\w\- ]+/g," ").replace(/\s+/g," ").trim()||"Financial statements")+".csv";
    downloads.save({filename:fn,data:new Blob(["﻿"+out.join("\r\n")],{type:"text/csv"})}).catch(function(e){
      if(!(e&&(e.code==="cancelled"||e.code==="declined"||e.code==="dismissed")))acSay("Couldn’t download. Try again.",true);});
  }
  function acEmail(){
    var L=["Hi,","","Here are the financial statements for "+bookName()+", prepared on a cash basis from bank transactions.",""];
    fsRows(computeFS()).forEach(function(s){L.push(s.title.toUpperCase());s.rows.filter(keep).forEach(function(r){L.push(r[2]==="h"?r[0]+":":"  "+r[0]+": "+acc(r[1]));});L.push("");});
    if(A.notes)L.push("Reviewer’s notes:",A.notes,"");
    L.push("Full details: "+TRACKER_URL);
    openMail({taskId:null,title:"Email the financial statements",to:"",subject:"Financial statements: "+bookName(),body:L.join("\n")});
  }

  /* inputs */
  function renderSrc(){var n=$("acSrc");n.textContent="";
    function chip(t,rm){var c=el("span",{"class":"chip"});c.appendChild(el("span",null,t));var b=el("button",{type:"button","aria-label":"Remove "+t},"×");b.addEventListener("click",rm);c.appendChild(b);n.appendChild(c);}
    acFiles.forEach(function(f,i){chip(f.name,function(){acFiles.splice(i,1);if(!acFiles.length)$("acFile").value="";renderSrc();});});
    if(acDrive)chip("Drive: "+acDrive.title,function(){acDrive=null;renderSrc();});
    n.hidden=!n.childNodes.length;}
  function useLink(){var v=$("acLink").value.trim();if(!v)return;
    if(!mcp){acSay("Google Drive isn’t set up: add googleClientId to config.js (see README.md).",true);return;}
    var m=/\/d\/([\w-]{15,})/.exec(v)||/[?&]id=([\w-]{15,})/.exec(v)||/^([\w-]{20,})$/.exec(v);
    if(!m){acSay("That doesn’t look like a Google Drive file link.",true);return;}
    acSay("Checking the link…");
    mcp.callTool(DRIVE,"get_file_metadata",{fileId:m[1],excludeContentSnippets:true}).then(function(r){var p=(r&&r.payload)||{};
      acDrive={id:String(p.id||m[1]),title:String(p.title||"Drive file"),mimeType:String(p.mimeType||"")};$("acLink").value="";acSay("");renderSrc();
    }).catch(function(e){acSay(mcpMsg(e),true);});}
  function acctFromDrive(f){acDrive={id:String(f.id),title:String(f.title||"Drive file"),mimeType:String(f.mimeType||"")};$("drv").close();renderSrc();}
  function setTab(t){document.body.classList.toggle("acct",t==="acct");$("tTasks").setAttribute("aria-pressed",String(t!=="acct"));$("tAcct").setAttribute("aria-pressed",String(t==="acct"));try{localStorage.setItem("tt-tab",t);}catch(e){}if(t==="acct"&&typeof clAuto==="function"&&clients)clAuto();}
  $("tTasks").addEventListener("click",function(){setTab("tasks");});
  $("tAcct").addEventListener("click",function(){setTab("acct");});
  (function(){var t="tasks";try{t=localStorage.getItem("tt-tab")||"tasks";}catch(e){}setTab(t);})();
  (function(){var s=$("acTxF");s.appendChild(el("option",{value:""},"All accounts"));s.appendChild(el("option",{value:"uncat"},"Needs review"));COA.forEach(function(c){if(c[0]!=="uncat")s.appendChild(el("option",{value:c[0]},c[1]));});})();
  $("acFile").addEventListener("change",function(){acFiles=Array.prototype.slice.call($("acFile").files||[]);renderSrc();});
  $("acLinkGo").addEventListener("click",useLink);
  $("acLink").addEventListener("keydown",function(e){if(e.key==="Enter")useLink();});
  $("acBrowse").addEventListener("click",function(){openDrive("acct");});
  $("acRun").addEventListener("click",acRun);
  $("acStop").addEventListener("click",function(){if(acCtl)acCtl.abort();});
  $("acSave").addEventListener("click",saveBook);
  $("acDl").addEventListener("click",downloadFS);
  $("acEmail").addEventListener("click",acEmail);
  $("acReview").addEventListener("click",function(){if(!sample||acCtl||!A.rows.length)return;var ctl=new AbortController();acCtl=ctl;$("acReview").disabled=true;setStep("rev","active","Checking…");
    reviewer(ctl.signal).then(function(){setStep("rev","done","Notes ready");}).catch(function(e){setStep("rev","fail","Didn’t finish");$("acNotes").textContent=(e&&e.text)||A.notes||"";acSay(acErrMsg(e),!(e&&e.code==="cancelled"));})
      .then(function(){acCtl=null;$("acReview").disabled=false;});});
  $("acTxQ").addEventListener("input",function(){acTxLimit=300;renderTx();});
  $("acTxF").addEventListener("change",function(){acTxLimit=300;renderTx();});
  $("acMore").addEventListener("click",function(){acTxLimit+=300;renderTx();});

  /* ---------- Client data reminders ---------- */
  var clients={}, clUnsub=null, clEditing=null, clChecked={}, clArmed=null;
  function clSay(m,err){var s=$("clStatus");s.textContent=m||"";s.className="status"+(err?" err":"");}
  function ymOf(d){return d.getFullYear()+"-"+pad(d.getMonth()+1);}
  function monthName(ym){var p=ym.split("-");return new Date(+p[0],+p[1]-1,1).toLocaleDateString(undefined,{month:"long",year:"numeric"});}
  function fmtShort(d){return d.toLocaleDateString(undefined,{day:"numeric",month:"short"});}
  function fmtLong(d){return d.toLocaleDateString(undefined,{day:"numeric",month:"long",year:"numeric"});}
  function dueDate(c,ym){var p=ym.split("-"),dd=Math.min(Math.max(parseInt(c.dueDay,10)||5,1),28);return new Date(+p[0],+p[1]-1,dd);}
  function windowStart(c,ym){var d=dueDate(c,ym);return new Date(d.getFullYear(),d.getMonth()-1,d.getDate()+1);}
  function clState(c){var ym=ymOf(new Date()),rec=c.received&&c.received[ym],due=dueDate(c,ym),t=today();
    if(rec)return {k:"ok",ym:ym,due:due,rec:rec};
    if(t<=due)return {k:"wait",ym:ym,due:due};
    return {k:"late",ym:ym,due:due,days:Math.round((t-due)/864e5)};}
  function bccs(){return $("mBcc").value.split(/[,;\s]+/).map(function(s){return s.trim();}).filter(Boolean);}
  function parseDriveId(v){var m=/\/folders\/([\w-]{15,})/.exec(v)||/\/d\/([\w-]{15,})/.exec(v)||/[?&]id=([\w-]{15,})/.exec(v)||/^([\w-]{20,})$/.exec(v);return m?m[1]:null;}

  function watchClients(){
    if(clUnsub||!db)return;
    clUnsub=db.collection("clients").onSnapshot(function(snap){
      var next={};snap.docs.forEach(function(d){var v={},x=d.data()||{};for(var k in x)v[k]=x[k];next[d.id]=v;});
      clients=next;renderClients();clAuto();
    },function(){});
  }
  function clAuto(){
    if(!mcp||!db||!document.body.classList.contains("acct"))return;
    if(mcp.hasToken&&!mcp.hasToken())return;
    var q=Object.keys(clients).filter(function(id){var c=clients[id];return c.driveId&&!clChecked[id]&&clState(c).k!=="ok";});
    q.forEach(function(id){clChecked[id]=1;});
    q.reduce(function(p,id){return p.then(function(){return clCheck(id,true);});},Promise.resolve());
  }
  function clCheck(id,quiet){
    var c=clients[id];if(!c||!c.driveId||!mcp||!db)return Promise.resolve(false);
    var st=clState(c);if(st.k==="ok")return Promise.resolve(true);
    var sinceD=windowStart(c,st.ym),since=sinceD.toISOString().replace(/\.\d+Z$/,"Z");
    if(!quiet)clSay("Checking "+(c.name||"the client")+"’s Google Drive…");
    var call=c.isFolder
      ?mcp.callTool(DRIVE,"search_files",{query:"'"+String(c.driveId).replace(/'/g,"")+"' in ancestors and trashed = false and mimeType != 'application/vnd.google-apps.folder' and createdTime >= '"+since+"'",pageSize:10,excludeContentSnippets:true,orderBy:"modifiedTime desc"}).then(function(r){return ((r&&r.payload)||{}).files||[];})
      :mcp.callTool(DRIVE,"get_file_metadata",{fileId:c.driveId,excludeContentSnippets:true}).then(function(r){var f=(r&&r.payload)||{};return f.modifiedTime&&new Date(f.modifiedTime)>=sinceD?[f]:[];});
    return call.then(function(files){
      if(!files.length){if(!quiet)clSay("Nothing new in "+(c.name||"the client")+"’s Drive "+(c.isFolder?"folder":"file")+" since "+fmtShort(sinceD)+".");return false;}
      var f=files[0],o={};
      o[st.ym]={at:Date.parse(f.createdTime||f.modifiedTime)||Date.now(),auto:true,fileId:String(f.id||""),file:String(f.title||"").slice(0,200),mime:String(f.mimeType||""),count:files.length,by:myId||null};
      return db.doc("clients/"+id).update({received:o}).then(function(){if(!quiet)clSay("Found "+files.length+" new file"+(files.length===1?"":"s")+" from "+(c.name||"the client")+".");return true;});
    }).catch(function(e){if(!quiet)clSay(e&&e.code&&/^(needs_reauth|server_not_connected|selection_required|server_not_found|not_in_manifest|approval_required|consent_required|blocked_by_policy|server_unavailable|rate_limited|not_granted|capability_disabled|capability_removed|tool_error|upstream_error)$/.test(e.code)?mcpMsg(e):"Couldn’t update that client. Try again.",true);return false;});
  }
  function clMark(id,on){
    var c=clients[id];if(!c||!db)return;var ym=ymOf(new Date()),o={};
    o[ym]=on?{at:Date.now(),auto:false,by:myId||null}:null;
    db.doc("clients/"+id).update({received:o}).then(function(){clSay(on?"Marked "+(c.name||"client")+" as received.":"");})
      .catch(function(){clSay("Couldn’t update that client. Try again.",true);});
  }
  function logReminders(ids,ym){
    if(!db)return;
    ids.forEach(function(id){var c=clients[id];if(!c)return;var o={};o[ym]=(((c.reminders||{})[ym])||[]).concat(Date.now());
      db.doc("clients/"+id).update({reminders:o}).catch(function(){});});
  }
  function clRemind(id){
    var c=clients[id];if(!c)return;var st=clState(c);
    var L=["Dear "+(c.name||"client")+",","",
      "This is a friendly reminder that we haven’t yet received your documents for "+monthName(st.ym)+", which were due by "+fmtLong(st.due)+".","",
      c.link?"Please upload your bank statements and any other documents to your shared Google Drive folder:\n"+c.link:"Please send your bank statements and any other documents by replying to this email.","",
      "If you’ve already shared them, please ignore this message. Thank you.","","Kind regards"];
    openMail({taskId:null,clientIds:[id],ym:st.ym,title:"Remind "+(c.name||"client"),to:c.email||"",subject:"Reminder: "+monthName(st.ym)+" documents (due "+fmtShort(st.due)+")",body:L.join("\n")});
  }
  function clRemindAll(){
    var ym=ymOf(new Date()),late=Object.keys(clients).filter(function(id){return clState(clients[id]).k==="late";});if(!late.length)return;
    var emails=[];late.forEach(function(id){(clients[id].email||"").split(/[,;\s]+/).forEach(function(e){if(e&&emails.indexOf(e)<0)emails.push(e);});});
    var L=["Dear client,","","This is a friendly reminder that we haven’t yet received your documents for "+monthName(ym)+", which were due earlier this month.","",
      "Please upload your bank statements and any other documents to your shared Google Drive folder as soon as you can.","",
      "If you’ve already shared them, please ignore this message. Thank you.","","Kind regards"];
    openMail({taskId:null,clientIds:late,ym:ym,title:"Remind "+late.length+" overdue clients",to:"",bcc:emails.join(", "),subject:"Reminder: "+monthName(ym)+" documents",body:L.join("\n")});
  }
  function clUse(id){
    var c=clients[id];if(!c)return;var rec=(c.received||{})[ymOf(new Date())];if(!rec||!rec.fileId)return;
    acDrive={id:rec.fileId,title:rec.file||"Drive file",mimeType:rec.mime||""};$("acBiz").value=c.name||"";renderSrc();
    acSay("“"+(rec.file||"The file")+"” is ready. Click Prepare financial statements.");
    $("acRun").scrollIntoView({behavior:"smooth",block:"center"});
  }
  function clEdit(id){
    var c=clients[id];if(!c)return;clEditing=id;
    $("clName").value=c.name||"";$("clEmail").value=c.email||"";$("clLink").value=c.link||"";$("clDay").value=c.dueDay||5;
    $("clAdd").textContent="Save changes";$("clCancel").hidden=false;$("clName").focus();
  }
  function clReset(){clEditing=null;["clName","clEmail","clLink"].forEach(function(i){$(i).value="";});$("clDay").value=5;$("clAdd").textContent="Add client";$("clCancel").hidden=true;}
  function clDel(id){
    var c=clients[id];if(!c||!db)return;
    if(clArmed!==id){clArmed=id;clSay("Click × again to remove “"+(c.name||"this client")+"” for everyone.");setTimeout(function(){if(clArmed===id){clArmed=null;clSay("");}},4000);return;}
    clArmed=null;db.doc("clients/"+id).delete().then(function(){clSay("Removed.");}).catch(function(){clSay("Couldn’t remove that client. Try again.",true);});
  }
  function clSave(){
    if(!db){clSay("Still connecting. Try again in a moment.",true);return;}
    var name=$("clName").value.trim(),emails=$("clEmail").value.split(/[,;\s]+/).filter(Boolean),link=$("clLink").value.trim(),day=parseInt($("clDay").value,10);
    if(!name){clSay("Add the client’s name.",true);$("clName").focus();return;}
    if(!emails.length||emails.some(function(e){return !validEmail(e);})){clSay("Add a valid email address for the client.",true);$("clEmail").focus();return;}
    if(!(day>=1&&day<=28)){clSay("The due day must be between 1 and 28.",true);$("clDay").focus();return;}
    var lid=link?parseDriveId(link):null;
    if(link&&!lid){clSay("That doesn’t look like a Google Drive folder or file link.",true);$("clLink").focus();return;}
    var base={name:name.slice(0,120),email:emails.join(", "),dueDay:day,driveId:lid||"",isFolder:!!(lid&&/\/folders\//.test(link)),
      link:lid?(safeUrl(link)||("https://drive.google.com/drive/folders/"+lid)):"",updatedBy:myId||null,updatedAt:Date.now()};
    var id=clEditing||("c"+Date.now().toString(36)+Math.random().toString(36).slice(2,6));
    $("clAdd").disabled=true;clSay("Saving…");
    var p=(lid&&mcp)?mcp.callTool(DRIVE,"get_file_metadata",{fileId:lid,excludeContentSnippets:true}).then(function(r){var m=(r&&r.payload)||{};
        if(m.mimeType){base.isFolder=/folder/.test(m.mimeType);if(!safeUrl(link)&&!base.isFolder)base.link="https://drive.google.com/file/d/"+lid+"/view";}}).catch(function(){}):Promise.resolve();
    p.then(function(){
      var ref=db.doc("clients/"+id);
      if(clEditing)return ref.update(base);
      base.received={};base.reminders={};base.createdBy=myId||null;base.createdAt=Date.now();return ref.set(base);
    }).then(function(){var was=!!clEditing;clReset();delete clChecked[id];clSay(was?"Saved.":"Added "+name+".");clAuto();})
      .catch(function(e){clSay(e&&e.code==="invalid_argument"?"Your account can’t change clients. Ask the admin to add you.":"Couldn’t save. Try again.",true);})
      .then(function(){$("clAdd").disabled=false;});
  }
  function renderClients(){
    var ul=$("clList"),ym=ymOf(new Date()),late=[];ul.textContent="";
    $("clMonth").textContent=monthName(ym);
    var ids=Object.keys(clients).sort(function(a,b){return (clients[a].name||"").localeCompare(clients[b].name||"");});
    $("clEmpty").hidden=ids.length>0;
    ids.forEach(function(id){
      var c=clients[id],st=clState(c);if(st.k==="late")late.push(id);
      var li=el("li",{"class":"cl "+st.k}),left=el("div");
      left.appendChild(el("b",null,c.name||"Client"));
      var sub=el("div",{"class":"by"});sub.appendChild(document.createTextNode(c.email||""));
      if(safeUrl(c.link)){sub.appendChild(document.createTextNode(" · "));sub.appendChild(el("a",{href:c.link,target:"_blank",rel:"noopener"},c.isFolder?"Drive folder":"Drive file"));}
      else sub.appendChild(document.createTextNode(" · no Drive link"));
      left.appendChild(sub);
      var stt=el("div",{"class":"clst"});
      stt.appendChild(el("span",{"class":"badge "+st.k},st.k==="ok"?"Received":st.k==="wait"?"Due "+fmtShort(st.due):"Overdue by "+st.days+" day"+(st.days===1?"":"s")));
      var info="";
      if(st.k==="ok")info=(st.rec.auto?"Found in Drive ":"Marked received ")+fmtShort(new Date(st.rec.at))+(st.rec.file?" · "+st.rec.file+(st.rec.count>1?" +"+(st.rec.count-1)+" more":""):"");
      var rem=((c.reminders||{})[ym])||[];
      if(rem.length&&st.k!=="ok")info=(info?info+" · ":"")+"Last reminder "+fmtShort(new Date(rem[rem.length-1]))+(rem.length>1?" ("+rem.length+" times)":"");
      if(info)stt.appendChild(el("span",{"class":"by"},info));
      var acts=el("div",{"class":"clacts"});
      function btn(t,fn,cls){var b=el("button",{type:"button","class":"mini"+(cls?" "+cls:"")},t);b.addEventListener("click",fn);acts.appendChild(b);}
      if(st.k!=="ok"){
        if(st.k==="late")btn("Send reminder",function(){clRemind(id);},"primary");
        if(c.driveId&&mcp)btn("Check Drive",function(){clCheck(id,false);});
        btn("Mark received",function(){clMark(id,true);},"acw");
        if(st.k!=="late")btn("Send reminder",function(){clRemind(id);});
      }else{
        if(st.rec.fileId&&sample)btn("Prepare statements",function(){clUse(id);},"primary");
        btn("Undo",function(){clMark(id,false);},"acw");
      }
      btn("Edit",function(){clEdit(id);},"acw");
      var x=el("button",{type:"button","class":"del acw",title:"Remove client","aria-label":"Remove "+(c.name||"client")},"×");
      x.addEventListener("click",function(){clDel(id);});acts.appendChild(x);
      li.appendChild(left);li.appendChild(stt);li.appendChild(acts);ul.appendChild(li);
    });
    $("clAll").hidden=late.length<2;$("clAll").textContent="Remind all "+late.length+" overdue";
    var bn=$("clBanner");bn.textContent="";
    if(late.length){
      bn.appendChild(document.createTextNode(late.length+" client"+(late.length===1?" hasn’t":"s haven’t")+" sent "+monthName(ym)+" data yet: "+late.map(function(i){return clients[i].name||"Client";}).slice(0,4).join(", ")+(late.length>4?" and more":"")+". "));
      var b=el("button",{type:"button","class":"linkish"},"Send reminders");
      b.addEventListener("click",function(){setTab("acct");$("clPanel").scrollIntoView({behavior:"smooth",block:"start"});});bn.appendChild(b);
    }
    bn.hidden=!late.length;
  }
  $("clAdd").addEventListener("click",clSave);
  $("clCancel").addEventListener("click",function(){clReset();clSay("");});
  $("clAll").addEventListener("click",clRemindAll);
  ["clName","clEmail","clLink","clDay"].forEach(function(i){$(i).addEventListener("keydown",function(e){if(e.key==="Enter")clSave();});});
  renderClients();

  renderAll();
  var timer=setTimeout(function(){if(!db)say("Still connecting… If this doesn’t clear, reload the page.",true);},15000);
  if(!window.claude||!window.claude.use){clearTimeout(timer);say("The page didn’t start correctly. Check config.js and reload.",true);
    if($("gateMsg").textContent==="Loading…")$("gateMsg").textContent="Couldn’t load the sign-in service. Check your internet connection or any content blocker, then reload.";return;}
  window.claude.use("user").then(function(u){if(!u)return;user=u;
    u.id().then(function(id){myId=id;renderAll();});
    u.me().then(function(m){myEmail=m.email||"";});
  }).catch(function(){});
  window.claude.use("room").then(function(r){if(!r)return;room=r;
    r.onPeers(function(ch){peersList=ch.peers.slice();wantProfiles();renderHere();renderWork();},function(){room=null;peersList=[];renderHere();renderWork();});
    window.claude.use("user").then(function(u){if(u)u.me().then(function(m){r.presence({who:{c:m.color,t:Date.now()}}).catch(function(){});});}).catch(function(){});
  }).catch(function(){});
  window.claude.use("assets").then(function(a){assets=a;if(a)renderWork();}).catch(function(){});
  window.claude.use("downloads").then(function(d){downloads=d;}).catch(function(){});
  window.claude.use("gmail").then(function(g){gmail=g;}).catch(function(){});
  window.claude.use("mcp").then(function(m){mcp=m;$("drvBtn").hidden=!m;$("acBrowse").hidden=!m;if(m){renderWork();renderClients();m.listTools().then(function(r){fileArgs=!!(r&&r.fileArgs);}).catch(function(){});}}).catch(function(){});
  window.addEventListener("tt-google-connected",function(){clAuto();});
  window.claude.use("sample").then(function(s){sample=s;
    if(!s){$("acRun").disabled=true;acSay("The accounting agents aren’t set up: add claudeProxyUrl to config.js (see README.md).",true);return;}
    if(s.limits)s.limits().then(function(l){imgMax=l&&l.images?Math.min(l.images.maxCount||1,5):0;}).catch(function(){});
  }).catch(function(){});
  window.claude.use("db").then(function(d){
    if(!d){clearTimeout(timer);say("Sign in to see and edit tasks.",true);return;}
    db=d;watchBooks();watchClients();
    db.collection("tasks").onSnapshot(function(snap){
      clearTimeout(timer);
      var next={};snap.docs.forEach(function(doc){var d=doc.data()||{},v={};for(var k in d)v[k]=d[k];v._id=doc.id;next[doc.id]=v;});
      tasks=next;addBtn.disabled=false;
      if(/^(Loading|Still connecting)/.test(statusEl.textContent))say("");
      renderAll();
    },function(e){clearTimeout(timer);say(e&&e.code==="invalid_argument"?"Your account doesn’t have access to this tracker’s data. Ask the admin to add you.":"Couldn’t load tasks. Reload the page to try again.",true);});
  }).catch(function(){clearTimeout(timer);say("Couldn’t load tasks. Reload the page to try again.",true);});
})();
