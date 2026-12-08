import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, GoogleAuthProvider, signInWithPopup, signOut, updateProfile, deleteUser, reauthenticateWithCredential, EmailAuthProvider, reauthenticateWithPopup
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, collection, getDocs, deleteDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebaseConfig.js";

const $ = (s) => document.querySelector(s);
const content = $("#content");
const pages = {home:"Trang chủ",assistant:"Trợ lý học tập",quiz:"Tạo câu hỏi",todo:"To-do",pomodoro:"Pomodoro",note:"Note",schedule:"Thời gian biểu",account:"Tài khoản",settings:"Cài đặt"};
const GEMINI_MODEL = "gemini-3.8-flash";
const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
let current="home", user=null, auth=null, db=null, modal=null;
let tasks=[], note="", notes=[], activeNoteId=null, chat=[], chatThreads=[], activeChatId=null, quiz=null, answers={}, submitted=false, quizHistory=[], activeQuizId=null;
const weekdayNames=["Thứ Hai","Thứ Ba","Thứ Tư","Thứ Năm","Thứ Sáu","Thứ Bảy","Chủ Nhật"];
let timetable=[];
try { const saved=JSON.parse(localStorage.getItem("scholar-lite-timetable")||"[]"); if(Array.isArray(saved)) timetable=saved; } catch {}
const pomodoroDefaults={focus:25,shortBreak:5,longBreak:15};
let pomodoroDurations={...pomodoroDefaults};
try {
  const storedPomodoro=JSON.parse(localStorage.getItem("scholar-lite-pomodoro")||"null");
  if(storedPomodoro) for(const key of Object.keys(pomodoroDefaults)) {
    const value=Number(storedPomodoro[key]);
    if(Number.isInteger(value)&&value>=1&&value<=180) pomodoroDurations[key]=value;
  }
} catch {}
let timerMode="focus", timerSeconds=pomodoroDurations.focus*60, timerId=null;

const themeStorageKey = "scholar-lite-theme";
function applyTheme(theme) {
  const dark = theme === "dark";
  document.documentElement.setAttribute("data-bs-theme", dark ? "dark" : "light");
  const button = $("#themeToggle");
  if (button) {
    button.textContent = dark ? "☀" : "☾";
    button.setAttribute("aria-label", dark ? "Bật giao diện sáng" : "Bật giao diện tối");
    button.title = dark ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối";
  }
}
const savedTheme = localStorage.getItem(themeStorageKey);
applyTheme(savedTheme || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
function setTheme(theme, sync = true) {
  const safeTheme = theme === "dark" ? "dark" : "light";
  localStorage.setItem(themeStorageKey, safeTheme);
  applyTheme(safeTheme);
  if (sync && user && db) saveData();
}
$("#themeToggle").addEventListener("click", () => {
  const nextTheme = document.documentElement.getAttribute("data-bs-theme") === "dark" ? "light" : "dark";
  setTheme(nextTheme);
});

const firebaseConfigured = firebaseConfig.apiKey && !firebaseConfig.apiKey.startsWith("YOUR_");
if (firebaseConfigured) {
  const app=initializeApp(firebaseConfig); auth=getAuth(app); db=getFirestore(app);
  onAuthStateChanged(auth, async (u)=>{
    user=u;
    tasks=[];note="";notes=[];activeNoteId=null;quizHistory=[];activeQuizId=null;quiz=null;answers={};submitted=false;timetable=[];
    pomodoroDurations={...pomodoroDefaults};timerSeconds=pomodoroDurations[timerMode]*60;
    chatThreads=[];activeChatId=null;chat=[];
    updateAuth();
    if(user){await loadData();await loadChatHistory();}
    render();
  });
}
function updateAuth(){
 const button=$("#authBtn"),menu=$("#profileMenu");if(!button)return;
 if(user){const label=user.displayName||user.email||"Tài khoản";
 button.innerHTML=user.photoURL?'<img class="nav-avatar" src="'+esc(user.photoURL)+'" alt=""> <span class="profile-button-label">'+esc(label)+'</span>':'<span class="profile-avatar-mini">'+esc(label.charAt(0).toUpperCase())+'</span> <span class="profile-button-label">'+esc(label)+'</span>';
 button.classList.remove("btn-primary");button.classList.add("btn-outline-secondary","dropdown-toggle");button.setAttribute("data-bs-toggle","dropdown");menu?.classList.remove("d-none");
 }else{button.textContent="Đăng nhập";button.classList.remove("btn-outline-secondary","dropdown-toggle");button.classList.add("btn-primary");button.removeAttribute("data-bs-toggle");menu?.classList.add("d-none");}
}
function toast(s){ const el=$("#notice"); el.textContent=s; el.classList.remove("d-none"); setTimeout(()=>el.classList.add("d-none"),3000); }
function esc(s){ return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function renderMarkdown(source) {
  const raw = String(source ?? "");
  const html = window.marked ? marked.parse(raw, { gfm: true, breaks: true }) : esc(raw).replaceAll("\n", "<br>");
  return window.DOMPurify ? DOMPurify.sanitize(html) : esc(raw).replaceAll("\n", "<br>");
}
function renderMath(root) {
  if (!root || !window.renderMathInElement) return;
  renderMathInElement(root, {delimiters:[
    {left:"$",right:"$",display:true}, {left:"\\[",right:"\\]",display:true},
    {left:"$",right:"$",display:false}, {left:"\\(",right:"\\)",display:false}
  ],throwOnError:false,strict:"ignore"});
}

async function loadData(){
  try {
    const snap=await getDoc(doc(db,"users",user.uid,"scholarLite","data"));
    let migrateLocalSchedule=false;
    let migratePreferences=false;
    if(snap.exists()){
      const d=snap.data();
      tasks=Array.isArray(d.tasks)?d.tasks:[];
      note=d.note||"";
      quizHistory=Array.isArray(d.quizHistory)?d.quizHistory:[];
      if(d.theme==="dark"||d.theme==="light") setTheme(d.theme,false);
      else migratePreferences=true;
      if(d.pomodoroDurations&&typeof d.pomodoroDurations==="object") {
        for(const key of Object.keys(pomodoroDefaults)) {
          const value=Number(d.pomodoroDurations[key]);
          if(Number.isInteger(value)&&value>=1&&value<=180) pomodoroDurations[key]=value;
        }
        localStorage.setItem("scholar-lite-pomodoro",JSON.stringify(pomodoroDurations));
        timerSeconds=pomodoroDurations[timerMode]*60;
      } else migratePreferences=true;
      if(Array.isArray(d.timetable)){
        timetable=d.timetable.filter(item=>item&&typeof item.title==="string"&&Number.isInteger(Number(item.day))&&Number(item.day)>=0&&Number(item.day)<=6&&/^([01]\d|2[0-3]):[0-5]\d$/.test(item.start)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(item.end)&&item.end>item.start)
          .map((item,index)=>({id:String(item.id||("event-"+index)),title:item.title.slice(0,80),day:Number(item.day),start:item.start,end:item.end}));
        localStorage.setItem("scholar-lite-timetable",JSON.stringify(timetable));
        localStorage.setItem("scholar-lite-timetable-owner",user.uid);
      } else {
        // Migrate browser-only events only when they are not already associated with another account.
        const localOwner=localStorage.getItem("scholar-lite-timetable-owner");
        try {
          const localSchedule=JSON.parse(localStorage.getItem("scholar-lite-timetable")||"[]");
          timetable=localOwner&&localOwner!==user.uid?[]:(Array.isArray(localSchedule)?localSchedule:[]);
        } catch { timetable=[]; }
        migrateLocalSchedule=true;
      }
      if(Array.isArray(d.notes)){
        notes=d.notes.map((item,index)=>({
          id:item.id||("note-"+index),
          title:item.title||"Ghi chú không có tiêu đề",
          content:item.content||"",
          updatedAt:item.updatedAt||""
        }));
      } else if(note.trim()) {
        notes=[{id:"legacy-note",title:"Ghi chú của tôi",content:note,updatedAt:""}];
      }
      activeNoteId=notes[0]?.id||null;
    } else {
      const localOwner=localStorage.getItem("scholar-lite-timetable-owner");
      try {
        const localSchedule=JSON.parse(localStorage.getItem("scholar-lite-timetable")||"[]");
        timetable=localOwner&&localOwner!==user.uid?[]:(Array.isArray(localSchedule)?localSchedule:[]);
      } catch { timetable=[]; }
      migrateLocalSchedule=true;
    }
    if(migrateLocalSchedule||migratePreferences){
      const saved=await saveData();
      if(saved&&migrateLocalSchedule&&timetable.length) toast("Đã chuyển thời gian biểu cũ lên Firebase.");
    }
  }
  catch(e){console.warn(e);toast("Không thể tải dữ liệu Firebase.");}
}
async function saveData(){
  if(!user||!db)return;
  try{
    await setDoc(doc(db,"users",user.uid,"scholarLite","data"),{tasks,note,notes,timetable,quizHistory,pomodoroDurations,theme:document.documentElement.getAttribute("data-bs-theme")==="dark"?"dark":"light",updatedAt:new Date().toISOString()},{merge:true});
    localStorage.setItem("scholar-lite-timetable",JSON.stringify(timetable));
    localStorage.setItem("scholar-lite-timetable-owner",user.uid);
    return true;
  } catch(e){
    console.warn("Firestore save failed:",e);
    toast("Không lưu được dữ liệu Firebase. Vui lòng kiểm tra kết nối và quyền Firestore.");
    return false;
  }
}

function chatCollectionRef(){
  return collection(db,"users",user.uid,"scholarLite","data","chats");
}
async function loadChatHistory(){
  if(!user||!db)return;
  try{
    const snapshot=await getDocs(chatCollectionRef());
    chatThreads=snapshot.docs.map(item=>({id:item.id,...item.data()}))
      .sort((a,b)=>(b.updatedAt||"").localeCompare(a.updatedAt||""));
    const selected=chatThreads.find(item=>item.id===activeChatId)||chatThreads[0]||null;
    activeChatId=selected?.id||null;
    chat=selected?.messages||[];
  }catch(e){
    console.warn(e);
    toast("Không thể tải lịch sử trò chuyện.");
  }
}
async function persistCurrentChat(){
  if(!user||!db||!activeChatId||!chat.length)return;
  const existing=chatThreads.find(item=>item.id===activeChatId);
  const firstUser=chat.find(item=>item.role==="user");
  const title=existing?.title||((firstUser?.text||"Cuộc trò chuyện mới").replace(/\s+/g," ").slice(0,48));
  const updatedAt=new Date().toISOString();
  const record={title,messages:chat.slice(-60),updatedAt};
  try{
    await setDoc(doc(chatCollectionRef(),activeChatId),record,{merge:true});
    const index=chatThreads.findIndex(item=>item.id===activeChatId);
    const entry={id:activeChatId,...record};
    if(index>=0)chatThreads[index]=entry;else chatThreads.unshift(entry);
    chatThreads.sort((a,b)=>(b.updatedAt||"").localeCompare(a.updatedAt||""));
    updateChatHistoryList();
  }catch(e){
    console.warn(e);
    toast("Không lưu được lịch sử chat: "+e.message);
  }
}
function createChat(){
  const id=globalThis.crypto?.randomUUID?.()||("chat-"+Date.now()+"-"+Math.random().toString(36).slice(2));
  activeChatId=id;
  chat=[];
  render();
  $("#prompt")?.focus();
}
async function selectChat(id){
  const selected=chatThreads.find(item=>item.id===id);
  if(!selected)return;
  activeChatId=id;
  chat=Array.isArray(selected.messages)?selected.messages:[];
  render();
}
async function deleteCurrentChat(){
  if(!activeChatId||!confirm("Xóa cuộc trò chuyện này?"))return;
  const id=activeChatId;
  if(user&&db){
    try{await deleteDoc(doc(chatCollectionRef(),id));}
    catch(e){toast("Không thể xóa cuộc trò chuyện: "+e.message);return;}
  }
  chatThreads=chatThreads.filter(item=>item.id!==id);
  const next=chatThreads[0]||null;
  activeChatId=next?.id||null;
  chat=next?.messages||[];
  render();
  toast("Đã xóa cuộc trò chuyện.");
}
function updateChatHistoryList(){
  const list=$("#chatHistoryList");
  if(!list)return;
  list.innerHTML=chatThreads.length?chatThreads.map(item=>`<button type="button" class="chat-history-item ${item.id===activeChatId?"active":""}" data-chat-id="${esc(item.id)}"><span class="chat-history-title">${esc(item.title||"Cuộc trò chuyện")}</span><small>${esc((item.updatedAt||"").slice(0,16).replace("T"," "))}</small></button>`).join(""):'<p class="small text-secondary mb-0">Chưa có lịch sử chat.</p>';
  list.querySelectorAll("[data-chat-id]").forEach(button=>button.onclick=()=>selectChat(button.dataset.chatId));
}

function go(p){if(!pages[p])return;current=p;closeSidebar();render();scrollTo({top:0,behavior:"smooth"});}
function closeSidebar(){$("#sidebar").classList.remove("open");$("#backdrop").classList.remove("show");}
document.addEventListener("click",e=>{const a=e.target.closest("[data-page]");if(a){e.preventDefault();go(a.dataset.page);}});
$("#sidebarToggle").onclick=()=>{$("#sidebar").classList.add("open");$("#backdrop").classList.add("show");};
$("#sidebarClose").onclick=closeSidebar; $("#backdrop").onclick=closeSidebar;
function openAuth(){if(!modal)modal=new bootstrap.Modal($("#authModal"));modal.show();}
$("#authBtn").onclick=()=>{if(!user)openAuth();};
$("#menuSignOut").onclick=async()=>{if(user&&auth){await signOut(auth);current="home";render();toast("Đã đăng xuất.");}};

$("#emailForm").onsubmit=async e=>{e.preventDefault();if(!auth){$("#authMessage").textContent="Hãy cấu hình Firebase trước.";return;}try{await signInWithEmailAndPassword(auth,$("#email").value.trim(),$("#password").value);modal.hide();}catch(x){$("#authMessage").textContent=x.message;}};
$("#registerBtn").onclick=async()=>{if(!auth){$("#authMessage").textContent="Hãy cấu hình Firebase trước.";return;}try{await createUserWithEmailAndPassword(auth,$("#email").value.trim(),$("#password").value);modal.hide();}catch(x){$("#authMessage").textContent=x.message;}};
$("#googleBtn").onclick=async()=>{if(!auth){$("#authMessage").textContent="Hãy cấu hình Firebase trước.";return;}try{await signInWithPopup(auth,new GoogleAuthProvider());modal.hide();}catch(x){$("#authMessage").textContent=x.message;}};

function render(){
 document.title=pages[current]+" · Scholar Lite";
 document.querySelectorAll("#topNav [data-page]").forEach(a=>a.classList.toggle("active",a.dataset.page===current));
 if(current==="account"){
  const label=user?.displayName||"Chưa đặt tên";
  const email=user?.email||"";
  const joined=user?.metadata?.creationTime?new Date(user.metadata.creationTime).toLocaleDateString("vi-VN",{day:"2-digit",month:"long",year:"numeric"}):"Không có thông tin";
  const avatar=user?.photoURL?'<img class="account-avatar" src="'+esc(user.photoURL)+'" alt="Ảnh đại diện">':'<div class="account-avatar account-avatar-placeholder">'+esc((label!=="Chưa đặt tên"?label:email||"U").charAt(0).toUpperCase())+'</div>';
  const providers=(user?.providerData||[]).map(p=>p.providerId==="google.com"?"Google":p.providerId==="password"?"Email và mật khẩu":p.providerId).join(", ")||"Không rõ";
  content.innerHTML='<div class="account-page"><div class="mb-4"><p class="small text-primary fw-semibold text-uppercase mb-1">Hồ sơ cá nhân</p><h1 class="h2 fw-bold mb-1">Tài khoản</h1><p class="text-secondary mb-0">Thông tin và trạng thái tài khoản Scholar Lite.</p></div><section class="app-card account-summary"><div class="d-flex flex-wrap align-items-center gap-3">'+avatar+'<div class="min-w-0"><h2 class="h4 fw-bold mb-1">'+esc(label)+'</h2><p class="text-secondary mb-2">'+esc(email)+'</p><span class="badge text-bg-success">Đang hoạt động</span></div><button class="btn btn-outline-primary ms-lg-auto" data-page="settings">Chỉnh sửa hồ sơ</button></div></section><div class="row g-3 mt-1"><div class="col-md-6"><div class="app-card account-detail"><span class="small text-secondary">Tên người dùng</span><strong>'+esc(label)+'</strong></div></div><div class="col-md-6"><div class="app-card account-detail"><span class="small text-secondary">Email đăng ký</span><strong class="text-break">'+esc(email||"Chưa cung cấp")+'</strong></div></div><div class="col-md-6"><div class="app-card account-detail"><span class="small text-secondary">Ngày tham gia</span><strong>'+joined+'</strong></div></div><div class="col-md-6"><div class="app-card account-detail"><span class="small text-secondary">Phương thức đăng nhập</span><strong>'+esc(providers)+'</strong></div></div></div><p class="small text-secondary mt-3">Thông tin hồ sơ được quản lý bởi Firebase Authentication.</p></div>';
 }
 if(current==="settings"){
  const dark=document.documentElement.getAttribute("data-bs-theme")==="dark";
  content.innerHTML='<div class="settings-page"><div class="mb-4"><p class="small text-primary fw-semibold text-uppercase mb-1">Tùy chỉnh</p><h1 class="h2 fw-bold mb-1">Cài đặt</h1><p class="text-secondary mb-0">Quản lý giao diện, hồ sơ và dữ liệu của bạn.</p></div><section class="app-card mb-3"><h2 class="h5 fw-bold mb-3">Giao diện</h2><p class="text-secondary small">Chọn chế độ hiển thị.</p><div class="theme-choice"><button class="btn '+(!dark?"btn-primary":"btn-outline-secondary")+'" id="settingsLight">☀ Sáng</button><button class="btn '+(dark?"btn-primary":"btn-outline-secondary")+'" id="settingsDark">☾ Tối</button></div></section><section class="app-card mb-3"><h2 class="h5 fw-bold mb-3">Chỉnh sửa hồ sơ</h2>'+(user?'<form id="profileForm" class="row g-3"><div class="col-12"><label class="form-label" for="profileName">Username / Tên hiển thị</label><input id="profileName" class="form-control" maxlength="60" value="'+esc(user.displayName||"")+'" placeholder="Tên hiển thị"></div><div class="col-12"><label class="form-label" for="profilePhoto">URL ảnh đại diện</label><input id="profilePhoto" class="form-control" type="url" value="'+esc(user.photoURL||"")+'" placeholder="https://..."><div class="form-text">Dùng đường dẫn ảnh HTTPS công khai.</div></div><div class="col-12"><button class="btn btn-primary" type="submit">Lưu hồ sơ</button></div></form>':'<p class="text-secondary mb-0">Đăng nhập để chỉnh sửa hồ sơ.</p>')+'</section><section class="app-card settings-danger"><h2 class="h5 fw-bold mb-2">Khu vực nguy hiểm</h2><p class="small text-secondary">Các thao tác này không thể hoàn tác.</p><div class="d-flex flex-wrap justify-content-between align-items-center gap-3 py-3 border-top"><div><strong>Xóa dữ liệu Scholar Lite</strong><p class="small text-secondary mb-0">Xóa công việc, ghi chú, thời gian biểu, lịch sử chat, quiz và thiết lập.</p></div><button class="btn btn-outline-danger" id="deleteAppData" '+(!user?"disabled":"")+' >Xóa dữ liệu</button></div><div class="d-flex flex-wrap justify-content-between align-items-center gap-3 py-3 border-top"><div><strong>Xóa tài khoản</strong><p class="small text-secondary mb-0">Xóa dữ liệu Scholar Lite và tài khoản Firebase.</p></div><button class="btn btn-danger" id="deleteAccount" '+(!user?"disabled":"")+' >Xóa tài khoản</button></div></section></div>';
 }
 if(current==="home") content.innerHTML=`<section class="hero mb-4"><p class="text-primary fw-semibold">KHÔNG GIAN HỌC TẬP CỦA BẠN</p><h1 class="display-5 fw-bold">Học tập gọn nhẹ hơn.</h1><p class="lead text-secondary">Hỏi bài, tạo trắc nghiệm, quản lý công việc, tập trung và ghi chú trong một nơi.</p><button class="btn btn-primary me-2" data-page="assistant">Bắt đầu học</button><button class="btn btn-outline-primary" data-page="todo">Xem To-do</button></section><div class="app-card live-clock-card mb-4"><div class="row align-items-center g-3"><div class="col-md-7"><div class="small text-secondary text-uppercase fw-semibold">Ngày và giờ hiện tại</div><div class="live-clock-time" id="homeClock">--:--:--</div><div class="text-secondary" id="homeDate">Đang tải ngày...</div></div><div class="col-md-5 text-md-end"><div class="small text-secondary mb-2">Lịch học của bạn</div><button class="btn btn-outline-primary" data-page="schedule">Mở thời gian biểu →</button></div></div></div><div class="row g-3">${["assistant","quiz","todo","pomodoro","note","schedule"].map(p=>`<div class="col-md-6 col-lg-4"><div class="app-card feature-card"><h5>${pages[p]}</h5><p class="text-secondary">Mở công cụ ${pages[p].toLowerCase()}.</p><button class="btn btn-sm btn-outline-primary" data-page="${p}">Mở công cụ</button></div></div>`).join("")}</div>`;
 if(current==="assistant") content.innerHTML=`<h1 class="h3 mb-3">Trợ lý học tập</h1><div class="row g-3"><div class="col-lg-4"><div class="app-card chat-history-panel"><div class="d-flex justify-content-between align-items-center gap-2 mb-3"><h2 class="h6 mb-0">Lịch sử chat</h2><button class="btn btn-sm btn-primary" id="newChat">＋ Chat mới</button></div><div id="chatHistoryList" class="chat-history-list"></div>${user?"":'<p class="small text-secondary mt-3 mb-0">Đăng nhập để đồng bộ và lưu lịch sử chat trên các thiết bị.</p>'}</div></div><div class="col-lg-8"><div class="app-card"><div id="chatLog" class="chat-log mb-3">${chat.map(m=>`<div class="chat-message ${m.role}"><strong>${m.role==="user"?"Bạn":"Gemini"}</strong><div class="markdown-body">${renderMarkdown(m.text)}</div></div>`).join("")}</div><textarea id="prompt" class="form-control mb-3" rows="4" placeholder="Nhập câu hỏi hoặc nội dung bài học..."></textarea><button class="btn btn-primary" id="askBtn">Gửi câu hỏi</button> <button class="btn btn-outline-danger" id="deleteChat">Xóa hội thoại</button><p class="small text-muted mt-3">Phản hồi được hiển thị dần khi Gemini tạo nội dung.</p></div></div></div>`;
 if(current==="quiz") content.innerHTML=`<h1 class="h3 mb-3">Tạo câu hỏi</h1><div class="app-card mb-3"><div class="row g-3"><div class="col-md-6"><label class="form-label">Môn học *</label><input id="subject" class="form-control" placeholder="Toán, Vật lý, Tiếng Anh..."></div><div class="col-md-6"><label class="form-label">Chủ đề</label><input id="topic" class="form-control" placeholder="Hàm số, Dao động..."></div><div class="col-md-6"><label class="form-label">Số câu</label><select id="count" class="form-select"><option>5</option><option>10</option><option>15</option></select></div><div class="col-md-6"><label class="form-label">Độ khó</label><select id="difficulty" class="form-select"><option>Dễ</option><option selected>Trung bình</option><option>Khó</option></select></div></div><button class="btn btn-primary mt-3" id="generate">Tạo quiz</button><div id="quizError" class="text-danger small mt-2"></div></div><div id="quizArea"></div><section class="app-card mt-3"><div class="d-flex justify-content-between align-items-center mb-2"><h2 class="h5 mb-0">Lịch sử bộ câu hỏi</h2><span class="small text-secondary">${quizHistory.length}/10</span></div><div id="quizHistoryList"></div></section>`;
 if(current==="todo") renderTodoPage();
 if(current==="pomodoro") content.innerHTML=`<h1 class="h3 mb-3">Pomodoro</h1>
   <div class="row g-3">
     <div class="col-lg-7"><div class="app-card text-center h-100">
       <div class="btn-group flex-wrap mb-4" role="group" aria-label="Chọn chế độ Pomodoro">
         <button class="btn ${timerMode==="focus"?"btn-primary":"btn-outline-primary"}" data-timer-mode="focus">Tập trung</button>
         <button class="btn ${timerMode==="shortBreak"?"btn-primary":"btn-outline-primary"}" data-timer-mode="shortBreak">Nghỉ ngắn</button>
         <button class="btn ${timerMode==="longBreak"?"btn-primary":"btn-outline-primary"}" data-timer-mode="longBreak">Nghỉ dài</button>
       </div>
       <div class="timer mb-3" id="timerDisplay">${formatTime(timerSeconds)}</div>
       <p class="text-secondary mb-3" id="timerModeLabel">${pomodoroModeLabel(timerMode)}</p>
       <button class="btn btn-primary" id="timerStart">${timerId?"Tạm dừng":"Bắt đầu"}</button>
       <button class="btn btn-outline-secondary" id="timerReset">Đặt lại</button>
     </div></div>
     <div class="col-lg-5"><div class="app-card h-100">
       <h2 class="h5 mb-3">Tùy chỉnh thời gian</h2>
       <form id="pomodoroSettings" class="d-grid gap-3">
         <div><label class="form-label" for="focusMinutes">Tập trung (phút)</label><input class="form-control" type="number" id="focusMinutes" min="1" max="180" required value="${pomodoroDurations.focus}"></div>
         <div><label class="form-label" for="shortBreakMinutes">Nghỉ ngắn (phút)</label><input class="form-control" type="number" id="shortBreakMinutes" min="1" max="180" required value="${pomodoroDurations.shortBreak}"></div>
         <div><label class="form-label" for="longBreakMinutes">Nghỉ dài (phút)</label><input class="form-control" type="number" id="longBreakMinutes" min="1" max="180" required value="${pomodoroDurations.longBreak}"></div>
         <button class="btn btn-outline-primary" type="submit">Lưu thiết lập</button>
         <p class="small text-secondary mb-0">Mỗi chế độ có thể đặt từ 1 đến 180 phút. Khi đăng nhập, thiết lập được đồng bộ qua Firebase.</p>
       </form>
     </div></div>
   </div>`;
 if(current==="schedule") {
    const days=weekdayNames.map((name,day)=>({name,day,items:timetable.filter(item=>Number(item.day)===day).sort((a,b)=>a.start.localeCompare(b.start))}));
    content.innerHTML=`<div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3"><div><h1 class="h3 mb-1">Thời gian biểu</h1><p class="text-secondary mb-0">Lập kế hoạch học tập theo từng ngày trong tuần.</p></div><span class="badge text-bg-light border">${timetable.length} hoạt động</span></div>
      <div class="app-card mb-3"><h2 class="h5 mb-3">＋ Thêm hoạt động</h2>
        <form id="scheduleForm" class="row g-3 align-items-end">
          <div class="col-md-4"><label class="form-label" for="scheduleTitle">Tên hoạt động</label><input class="form-control" id="scheduleTitle" maxlength="80" placeholder="Ví dụ: Toán THPTQG" required></div>
          <div class="col-md-2"><label class="form-label" for="scheduleDay">Ngày</label><select class="form-select" id="scheduleDay">${weekdayNames.map((name,index)=>`<option value="${index}">${name}</option>`).join("")}</select></div>
          <div class="col-6 col-md-2"><label class="form-label" for="scheduleStart">Bắt đầu</label><input class="form-control" type="time" id="scheduleStart" value="08:00" required></div>
          <div class="col-6 col-md-2"><label class="form-label" for="scheduleEnd">Kết thúc</label><input class="form-control" type="time" id="scheduleEnd" value="09:00" required></div>
          <div class="col-md-2"><button class="btn btn-primary w-100" type="submit">Thêm lịch</button></div>
        </form>
      </div>
      <div class="schedule-grid">${days.map(day=>`<section class="app-card schedule-day"><div class="d-flex justify-content-between align-items-center mb-3"><h2 class="h6 mb-0">${day.name}</h2><span class="small text-secondary">${day.items.length} mục</span></div>${day.items.length?day.items.map(item=>`<div class="schedule-event"><div class="d-flex justify-content-between align-items-start gap-2"><div class="min-w-0"><div class="fw-semibold">${esc(item.title)}</div><div class="small text-secondary">${esc(item.start)} – ${esc(item.end)}</div></div><button class="btn btn-sm btn-outline-danger schedule-delete" data-id="${esc(item.id)}" aria-label="Xóa ${esc(item.title)}">×</button></div></div>`).join(""):'<p class="small text-secondary mb-0">Chưa có hoạt động.</p>'}</section>`).join("")}</div>
      <p class="small text-secondary mt-3">${user?"Thời gian biểu được đồng bộ với tài khoản Firebase của bạn.":"Lịch hiện được lưu trên thiết bị này. Đăng nhập để đồng bộ giữa các thiết bị."}</p>`;
  }
  if(current==="schedule"){
    $("#scheduleForm").onsubmit=async e=>{
      e.preventDefault();
      const title=$("#scheduleTitle").value.trim(),day=Number($("#scheduleDay").value),start=$("#scheduleStart").value,end=$("#scheduleEnd").value;
      if(!title){toast("Vui lòng nhập tên hoạt động.");return;}
      if(!start||!end||end<=start){toast("Giờ kết thúc phải sau giờ bắt đầu.");return;}
      timetable.push({id:globalThis.crypto?.randomUUID?.()||("event-"+Date.now()+"-"+Math.random().toString(36).slice(2)),title,day,start,end});
      localStorage.setItem("scholar-lite-timetable",JSON.stringify(timetable));
      render();
      if(user&&db) { const saved=await saveData(); if(saved) toast("Đã thêm và đồng bộ hoạt động lên Firebase."); }
      else toast("Đã thêm hoạt động trên thiết bị. Đăng nhập để đồng bộ Firebase.");
    };
    document.querySelectorAll(".schedule-delete").forEach(button=>button.onclick=async()=>{
      timetable=timetable.filter(item=>item.id!==button.dataset.id);
      localStorage.setItem("scholar-lite-timetable",JSON.stringify(timetable));
      render();
      if(user&&db) { const saved=await saveData(); if(saved) toast("Đã xóa và đồng bộ thay đổi lên Firebase."); }
      else toast("Đã xóa hoạt động trên thiết bị.");
    });
  }
  if(current==="note") {
   const activeNote=notes.find(item=>item.id===activeNoteId)||null;
   content.innerHTML=`<div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3"><div><h1 class="h3 mb-1">Ghi chú</h1><p class="text-secondary mb-0 small">${notes.length} ghi chú</p></div><button class="btn btn-primary" id="addNote">＋ Thêm note</button></div>
   <div class="row g-3">
     <div class="col-md-4 col-lg-3"><div class="app-card h-100"><h2 class="h6 mb-3">Danh sách note</h2><div id="noteList" class="d-grid gap-2">${notes.length?notes.map(item=>`<button type="button" class="note-list-item text-start ${item.id===activeNoteId?"active":""}" data-note-id="${esc(item.id)}"><span class="d-block fw-semibold text-truncate">${esc(item.title||"Chưa đặt tiêu đề")}</span><small class="note-preview">${esc(item.content||"Chưa có nội dung").slice(0,65)}</small></button>`).join(""):'<p class="text-secondary small mb-0">Chưa có ghi chú. Hãy tạo note đầu tiên.</p>'}</div></div></div>
     <div class="col-md-8 col-lg-9"><div class="app-card">
       ${activeNote? `<label class="form-label" for="noteTitle">Tiêu đề</label><input id="noteTitle" class="form-control mb-3" maxlength="100" value="${esc(activeNote.title)}" placeholder="Tên ghi chú">
       <label class="form-label" for="noteArea">Nội dung</label><textarea id="noteArea" class="form-control note-area mb-3" placeholder="Viết ghi chú bằng Markdown và LaTeX...">${esc(activeNote.content)}</textarea>
       <div class="note-preview-panel mb-3"><div class="d-flex justify-content-between align-items-center mb-2"><strong class="small">Xem trước</strong><span class="small text-secondary">Markdown · LaTeX</span></div><div id="notePreview" class="markdown-body"></div></div>
       <div class="d-flex flex-wrap gap-2"><button class="btn btn-primary" id="saveNote">Lưu ghi chú</button><button class="btn btn-outline-danger" id="deleteNote">Xóa note</button></div>`:'<div class="text-center py-5"><p class="text-secondary mb-3">Chọn một ghi chú hoặc tạo note mới để bắt đầu.</p><button class="btn btn-primary" id="emptyAddNote">＋ Tạo note đầu tiên</button></div>'}
     </div></div>
   </div>`;
 }
 if(current==="settings"){
  $("#settingsLight").onclick=()=>{setTheme("light");render();};
  $("#settingsDark").onclick=()=>{setTheme("dark");render();};
  $("#profileForm")?.addEventListener("submit",async e=>{e.preventDefault();if(!user)return;const displayName=$("#profileName").value.trim().slice(0,60),photoURL=$("#profilePhoto").value.trim();if(photoURL&&!photoURL.startsWith("https://")){toast("Ảnh đại diện phải dùng đường dẫn HTTPS.");return;}try{await updateProfile(user,{displayName,photoURL:photoURL||null});updateAuth();toast("Đã cập nhật hồ sơ.");render();}catch(error){toast("Không thể cập nhật hồ sơ: "+error.message);}});
  $("#deleteAppData")?.addEventListener("click",async()=>{if(!user||!db)return;if(!confirm("Xóa toàn bộ công việc, ghi chú, thời gian biểu, lịch sử chat, quiz và thiết lập của tài khoản này? Thao tác không thể hoàn tác."))return;try{const chats=await getDocs(chatCollectionRef());await Promise.all(chats.docs.map(item=>deleteDoc(item.ref)));await deleteDoc(doc(db,"users",user.uid,"scholarLite","data"));tasks=[];note="";notes=[];quizHistory=[];activeQuizId=null;quiz=null;answers={};submitted=false;pomodoroDurations={...pomodoroDefaults};localStorage.setItem("scholar-lite-pomodoro",JSON.stringify(pomodoroDurations));activeNoteId=null;timetable=[];chat=[];chatThreads=[];activeChatId=null;["scholar-lite-timetable","scholar-lite-timetable-owner"].forEach(key=>localStorage.removeItem(key));render();toast("Đã xóa dữ liệu Scholar Lite.");}catch(error){toast("Không thể xóa hết dữ liệu: "+error.message);}});
  $("#deleteAccount")?.addEventListener("click",async()=>{if(!user||!auth||!db)return;if(!confirm("Bạn chắc chắn muốn xóa vĩnh viễn tài khoản Firebase cùng toàn bộ dữ liệu Scholar Lite?"))return;try{const providers=(user.providerData||[]).map(p=>p.providerId);if(providers.includes("password")){const password=prompt("Nhập mật khẩu hiện tại để xác thực lại:");if(password===null)return;if(!password){toast("Bạn chưa nhập mật khẩu.");return;}await reauthenticateWithCredential(user,EmailAuthProvider.credential(user.email,password));}else if(providers.includes("google.com")){await reauthenticateWithPopup(user,new GoogleAuthProvider());}else{toast("Nhà cung cấp đăng nhập này chưa hỗ trợ xác thực lại tự động.");return;}const chats=await getDocs(chatCollectionRef());await Promise.all(chats.docs.map(item=>deleteDoc(item.ref)));await deleteDoc(doc(db,"users",user.uid,"scholarLite","data"));await deleteUser(user);["scholar-lite-timetable","scholar-lite-timetable-owner"].forEach(key=>localStorage.removeItem(key));tasks=[];note="";notes=[];quizHistory=[];activeQuizId=null;quiz=null;answers={};submitted=false;pomodoroDurations={...pomodoroDefaults};localStorage.setItem("scholar-lite-pomodoro",JSON.stringify(pomodoroDurations));timetable=[];chat=[];chatThreads=[];activeChatId=null;current="home";render();toast("Tài khoản đã được xóa.");}catch(error){console.warn(error);toast(error.code==="auth/requires-recent-login"?"Cần đăng nhập lại rồi thử xóa tài khoản.":"Không thể xóa tài khoản: "+error.message);}});
 }
 if(current==="assistant"){
   updateChatHistoryList();
   $("#newChat").onclick=createChat;
   $("#askBtn").onclick=askGemini; $("#prompt").onkeydown=e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();askGemini();}};
   $("#deleteChat").onclick=deleteCurrentChat;
 }
 if(current==="quiz") { $("#generate").onclick=generateQuiz; renderQuizHistory(); }
 if(current==="todo") bindTodoPage();
 if(current==="note") {
   $("#addNote").onclick=()=>createNote();
   $("#emptyAddNote")?.addEventListener("click",()=>createNote());
   document.querySelectorAll("[data-note-id]").forEach(button=>button.onclick=()=>{
     activeNoteId=button.dataset.noteId;
     render();
   });
   if($("#noteArea")) { const updateNotePreview=()=>{ const preview=$("#notePreview"); if(preview){preview.innerHTML=renderMarkdown($("#noteArea").value);renderMath(preview);} }; updateNotePreview(); $("#noteArea").addEventListener("input",updateNotePreview); }
   if($("#saveNote")) $("#saveNote").onclick=()=>{
     const selected=notes.find(item=>item.id===activeNoteId);
     if(!selected)return;
     selected.title=$("#noteTitle").value.trim()||"Chưa đặt tiêu đề";
     selected.content=$("#noteArea").value;
     selected.updatedAt=new Date().toISOString();
     note=selected.content;
     saveData();
     toast("Đã lưu ghi chú.");
     render();
   };
   if($("#deleteNote")) $("#deleteNote").onclick=()=>{
     if(!confirm("Bạn có chắc muốn xóa ghi chú này?"))return;
     notes=notes.filter(item=>item.id!==activeNoteId);
     activeNoteId=notes[0]?.id||null;
     note=notes.find(item=>item.id===activeNoteId)?.content||"";
     saveData();
     render();
     toast("Đã xóa ghi chú.");
   };
 }
 if(current==="pomodoro"){
   document.querySelectorAll("[data-timer-mode]").forEach(button=>button.onclick=()=>selectPomodoroMode(button.dataset.timerMode));
   $("#timerStart").onclick=()=>{
     if(timerId){clearInterval(timerId);timerId=null;$("#timerStart").textContent="Tiếp tục";return;}
     if(timerSeconds<=0) timerSeconds=pomodoroDurations[timerMode]*60;
     $("#timerStart").textContent="Tạm dừng";
     timerId=setInterval(()=>{
       timerSeconds=Math.max(0,timerSeconds-1);
       $("#timerDisplay").textContent=formatTime(timerSeconds);
       if(!timerSeconds){
         clearInterval(timerId);timerId=null;
         $("#timerStart").textContent="Bắt đầu";
         toast(timerMode==="focus"?"Hoàn thành phiên tập trung! Đã đến giờ nghỉ.":"Đã hết giờ nghỉ. Sẵn sàng tập trung trở lại!");
       }
     },1000);
   };
   $("#timerReset").onclick=()=>{
     clearInterval(timerId);timerId=null;
     timerSeconds=pomodoroDurations[timerMode]*60;
     $("#timerDisplay").textContent=formatTime(timerSeconds);
     $("#timerStart").textContent="Bắt đầu";
   };
   $("#pomodoroSettings").onsubmit=async e=>{
     e.preventDefault();
     const next={
       focus:Number($("#focusMinutes").value),
       shortBreak:Number($("#shortBreakMinutes").value),
       longBreak:Number($("#longBreakMinutes").value)
     };
     if(Object.values(next).some(value=>!Number.isInteger(value)||value<1||value>180)){
       toast("Vui lòng nhập thời gian từ 1 đến 180 phút.");return;
     }
     pomodoroDurations=next;
     localStorage.setItem("scholar-lite-pomodoro",JSON.stringify(pomodoroDurations));
     await saveData();
     clearInterval(timerId);timerId=null;
     timerSeconds=pomodoroDurations[timerMode]*60;
     $("#timerDisplay").textContent=formatTime(timerSeconds);
     $("#timerStart").textContent="Bắt đầu";
     toast(user?"Đã lưu thiết lập Pomodoro và đồng bộ Firebase.":"Đã lưu thiết lập Pomodoro trên thiết bị này.");
   };
 }
 if(current==="quiz"&&quiz) renderQuiz();
}
let todoFilter="all", todoSearch="";
function renderTodoPage(){
 const today=new Date().toISOString().slice(0,10);
 const visible=tasks.map((task,index)=>({...task,index})).filter(task=>(todoFilter==="all"||(todoFilter==="active"&&!task.done)||(todoFilter==="done"&&task.done))&&String(task.text||"").toLocaleLowerCase("vi").includes(todoSearch.toLocaleLowerCase("vi")));
 const done=tasks.filter(task=>task.done).length, overdue=tasks.filter(task=>!task.done&&task.dueDate&&task.dueDate<today).length, progress=tasks.length?Math.round(done/tasks.length*100):0;
 const rows=visible.map(task=>{const p=task.priority||"medium",labels={high:"Ưu tiên cao",medium:"Trung bình",low:"Ưu tiên thấp"},late=!task.done&&task.dueDate&&task.dueDate<today;return '<article class="todo-item '+(task.done?"is-done":"")+'"><input class="form-check-input task-check" type="checkbox" data-i="'+task.index+'" '+(task.done?"checked":"")+'><div class="todo-item-main"><div class="todo-item-title '+(task.done?"task-done":"")+'">'+esc(task.text)+'</div><div class="todo-meta"><span class="todo-category">'+esc(task.category||"Học tập")+'</span><span class="todo-priority priority-'+p+'">'+(labels[p]||labels.medium)+'</span>'+(task.dueDate?'<span class="todo-due '+(late?"text-danger":"")+'">Hạn: '+new Date(task.dueDate+"T00:00:00").toLocaleDateString("vi-VN")+(late?" · Quá hạn":"")+'</span>':"")+'</div></div><button class="btn btn-sm btn-outline-danger task-del" data-i="'+task.index+'" aria-label="Xóa công việc">×</button></article>';}).join("");
 content.innerHTML='<div class="todo-page"><div class="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4"><div><div class="text-uppercase small fw-semibold text-primary mb-1">Quản lý công việc</div><h1 class="h2 fw-bold mb-1">To-do</h1><p class="text-secondary mb-0">Sắp xếp nhiệm vụ và theo dõi tiến độ mỗi ngày.</p></div><div class="todo-date small text-secondary">'+new Intl.DateTimeFormat("vi-VN",{weekday:"long",day:"2-digit",month:"long"}).format(new Date())+'</div></div>'+
 '<div class="row g-3 mb-4"><div class="col-6 col-lg-3"><div class="todo-stat"><span class="small text-secondary">Tổng công việc</span><strong>'+tasks.length+'</strong></div></div><div class="col-6 col-lg-3"><div class="todo-stat"><span class="small text-secondary">Đang thực hiện</span><strong>'+(tasks.length-done)+'</strong></div></div><div class="col-6 col-lg-3"><div class="todo-stat"><span class="small text-secondary">Hoàn thành</span><strong>'+done+'</strong></div></div><div class="col-6 col-lg-3"><div class="todo-stat"><span class="small text-secondary">Quá hạn</span><strong class="'+(overdue?"text-danger":"")+'">'+overdue+'</strong></div></div></div>'+
 '<div class="app-card todo-progress-card mb-4"><div class="d-flex justify-content-between mb-2"><strong>Tiến độ hoàn thành</strong><strong class="text-primary">'+progress+'%</strong></div><div class="progress" style="height:9px"><div class="progress-bar" style="width:'+progress+'%"></div></div></div>'+
 '<div class="app-card mb-4"><h2 class="h5 fw-bold mb-3">＋ Thêm công việc</h2><form id="taskForm" class="row g-2 align-items-end"><div class="col-12"><label class="form-label small" for="taskInput">Tên công việc</label><input id="taskInput" class="form-control" maxlength="180" placeholder="Ví dụ: Ôn tập chương Hàm số..." required></div><div class="col-6 col-md-4"><label class="form-label small" for="taskCategory">Danh mục</label><select id="taskCategory" class="form-select"><option>Học tập</option><option>Cá nhân</option><option>Khác</option></select></div><div class="col-6 col-md-4"><label class="form-label small" for="taskPriority">Ưu tiên</label><select id="taskPriority" class="form-select"><option value="medium">Trung bình</option><option value="high">Cao</option><option value="low">Thấp</option></select></div><div class="col-8 col-md-3"><label class="form-label small" for="taskDueDate">Hạn hoàn thành</label><input id="taskDueDate" class="form-control" type="date" min="'+today+'"></div><div class="col-4 col-md-1 d-grid"><button class="btn btn-primary" type="submit">＋</button></div></form></div>'+
 '<div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3"><h2 class="h5 fw-bold mb-0">Danh sách công việc</h2><div class="todo-filters"><button class="btn btn-sm '+(todoFilter==="all"?"btn-primary":"btn-outline-secondary")+'" data-todo-filter="all">Tất cả</button><button class="btn btn-sm '+(todoFilter==="active"?"btn-primary":"btn-outline-secondary")+'" data-todo-filter="active">Đang làm</button><button class="btn btn-sm '+(todoFilter==="done"?"btn-primary":"btn-outline-secondary")+'" data-todo-filter="done">Hoàn thành</button></div></div><input id="todoSearch" class="form-control mb-3" type="search" placeholder="Tìm công việc..." value="'+esc(todoSearch)+'">'+
 '<div class="todo-list">'+(rows||'<div class="todo-empty text-center p-5">'+(tasks.length?"Không tìm thấy công việc.":"Chưa có công việc nào. Hãy thêm nhiệm vụ đầu tiên.")+'</div>')+'</div><div class="d-flex justify-content-between flex-wrap gap-2 mt-3"><span class="small text-secondary">'+(user?"Đã bật đồng bộ Firebase.":"Dữ liệu được lưu trên thiết bị này.")+'</span>'+(done?'<button class="btn btn-sm btn-outline-danger" id="clearDone">Xóa việc đã hoàn thành</button>':"")+'</div></div>';
}
function bindTodoPage(){
 $("#taskForm").onsubmit=e=>{e.preventDefault();const value=$("#taskInput").value.trim();if(!value)return;tasks.unshift({text:value,done:false,category:$("#taskCategory").value,priority:$("#taskPriority").value,dueDate:$("#taskDueDate").value||""});todoFilter="all";todoSearch="";saveData();renderTodoPage();bindTodoPage();$("#taskInput").focus();};
 document.querySelectorAll("[data-todo-filter]").forEach(button=>button.onclick=()=>{todoFilter=button.dataset.todoFilter;renderTodoPage();bindTodoPage();});
 $("#todoSearch").oninput=e=>{todoSearch=e.target.value;const pos=e.target.selectionStart;renderTodoPage();bindTodoPage();const field=$("#todoSearch");field.focus();field.setSelectionRange(pos,pos);};
 document.querySelectorAll(".task-check").forEach(el=>el.onchange=()=>{const task=tasks[Number(el.dataset.i)];if(!task)return;task.done=el.checked;saveData();renderTodoPage();bindTodoPage();});
 document.querySelectorAll(".task-del").forEach(el=>el.onclick=()=>{tasks.splice(Number(el.dataset.i),1);saveData();renderTodoPage();bindTodoPage();});
 $("#clearDone")?.addEventListener("click",()=>{tasks=tasks.filter(task=>!task.done);saveData();renderTodoPage();bindTodoPage();toast("Đã xóa các công việc hoàn thành.");});
}
function createNote(){
  const id=(globalThis.crypto?.randomUUID?.()||("note-"+Date.now()+"-"+Math.random().toString(36).slice(2)));
  const item={id,title:"Ghi chú mới",content:"",updatedAt:new Date().toISOString()};
  notes.unshift(item);
  activeNoteId=id;
  note="";
  saveData();
  render();
  $("#noteTitle")?.focus();
}
function updateHomeClock(){
  const clock=$("#homeClock"),date=$("#homeDate");
  if(!clock||!date)return;
  const now=new Date();
  clock.textContent=new Intl.DateTimeFormat("vi-VN",{hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false}).format(now);
  date.textContent=new Intl.DateTimeFormat("vi-VN",{weekday:"long",day:"2-digit",month:"long",year:"numeric"}).format(now);
}
setInterval(updateHomeClock,1000);
function formatTime(s){return String(Math.floor(s/60)).padStart(2,"0")+":"+String(s%60).padStart(2,"0");}
function pomodoroModeLabel(mode){
  return ({focus:"Thời gian tập trung",shortBreak:"Thời gian nghỉ ngắn",longBreak:"Thời gian nghỉ dài"})[mode]||"Pomodoro";
}
function selectPomodoroMode(mode){
  if(!Object.prototype.hasOwnProperty.call(pomodoroDefaults,mode)) return;
  clearInterval(timerId);timerId=null;
  timerMode=mode;
  timerSeconds=pomodoroDurations[mode]*60;
  render();
}
let isAsking = false;

async function callGemini(prompt,systemInstruction,maxOutputTokens=700,onChunk=()=>{}){
 let lastError;
 for(let attempt=0;attempt<2;attempt++){
  let response;
  try{
   response=await fetch("/api/gemini",{
    method:"POST",
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify({prompt,systemInstruction,maxOutputTokens})
   });
  }catch(e){
   throw Error("Không kết nối được máy chủ Scholar Lite. Hãy kiểm tra kết nối mạng hoặc cấu hình Vercel.");
  }

  if(!response.ok){
   const data=await response.json().catch(()=>({}));
   lastError=Error(data.error||("Máy chủ trả về HTTP "+response.status));
   // Retry only temporary server/rate-limit errors, never auth or request errors.
   if(attempt===0&&[429,500,502,503,504].includes(response.status)){
    await new Promise(r=>setTimeout(r,900));
    continue;
   }
   if(response.status===401||response.status===403)throw Error("Gemini API key không hợp lệ hoặc chưa được cấp quyền.");
   throw lastError;
  }

  if(!response.body)throw Error("Trình duyệt không hỗ trợ nhận phản hồi dạng luồng.");
  const reader=response.body.getReader();
  const decoder=new TextDecoder();
  let buffer="",fullText="";
  try{
   while(true){
    const {value,done}=await reader.read();
    if(done)break;
    buffer+=decoder.decode(value,{stream:true});
    const events=buffer.split(/\r?\n\r?\n/);
    buffer=events.pop()||"";
    for(const eventText of events){
     const dataLine=eventText.split(/\r?\n/).find(line=>line.startsWith("data:"));
     if(!dataLine)continue;
     let event;
     try{event=JSON.parse(dataLine.slice(5).trim());}catch{continue;}
     if(event.error)throw Error(event.error);
     if(typeof event.text==="string"&&event.text){
      fullText+=event.text;
      onChunk(event.text);
     }
    }
   }
   buffer+=decoder.decode();
   if(buffer.trim()){
    const dataLine=buffer.split(/\r?\n/).find(line=>line.startsWith("data:"));
    if(dataLine){
     const event=JSON.parse(dataLine.slice(5).trim());
     if(event.error)throw Error(event.error);
     if(typeof event.text==="string"){fullText+=event.text;onChunk(event.text);}
    }
   }
  }catch(e){
   try{await reader.cancel();}catch{}
   throw e;
  }
  if(!fullText.trim())throw Error("Gemini chưa trả về nội dung. Hãy thử lại.");
  return fullText.trim();
 }
 throw lastError||Error("Không thể kết nối Gemini.");
}
function updateChatLog(){
 const log=$("#chatLog");
 if(!log)return;
 log.innerHTML=chat.map(m=>`<div class="chat-message ${m.role}"><strong>${m.role==="user"?"Bạn":"Gemini"}</strong><div>${esc(m.text).replace(/\n/g,"<br>")}</div></div>`).join("");
 renderMath(log);
 log.scrollTop=log.scrollHeight;
}
async function askGemini(){
 if(isAsking)return;
 const input=$("#prompt"),prompt=input.value.trim();if(!prompt)return;
 if(!activeChatId) activeChatId=globalThis.crypto?.randomUUID?.()||("chat-"+Date.now()+"-"+Math.random().toString(36).slice(2));
 isAsking=true;
 chat.push({role:"user",text:prompt});
 input.value="";
 const context=chat.slice(-6).map(m=>(m.role==="user"?"Người học: ":"Trợ lý: ")+m.text.slice(0,1200)).join("\n\n");
 const answerIndex=chat.length;
 chat.push({role:"model",text:""});
 render();
 const btn=$("#askBtn");if(btn){btn.disabled=true;btn.textContent="Đang tạo câu trả lời...";}
 try{
  await callGemini(context,"Bạn là trợ lý học tập. Trả lời tiếng Việt chính xác, trực tiếp và súc tích. Ưu tiên câu trả lời ngắn gọn, có cấu trúc; chỉ giải thích dài khi người học yêu cầu.",550,chunk=>{
   chat[answerIndex].text+=chunk;
   updateChatLog();
  });
 }catch(e){
  chat[answerIndex].text="Lỗi: "+e.message;
  updateChatLog();
 }finally{
  isAsking=false;
  await persistCurrentChat();
  render();
 }
}
async function generateQuiz(){
 const subject=$("#subject").value.trim(),topic=$("#topic").value.trim(),count=Number($("#count").value),difficulty=$("#difficulty").value;
 const err=$("#quizError"),btn=$("#generate");err.textContent="";if(!subject){err.textContent="Vui lòng nhập môn học.";return;}
 btn.disabled=true;btn.textContent="Đang tạo...";
 try{
  const prompt=`Tạo ${count} câu trắc nghiệm tiếng Việt về ${subject}; chủ đề: ${topic||"kiến thức cốt lõi"}; độ khó: ${difficulty}. Mỗi câu có 4 lựa chọn, một đáp án đúng. Chỉ trả JSON: {"title":"...","questions":[{"question":"...","options":["A","B","C","D"],"answer":0,"explanation":"..."}]}.`;
  const raw=await callGemini(prompt,"Tạo câu hỏi ngắn, chính xác. Chỉ trả JSON hợp lệ, không markdown.",Math.min(2800,300+count*165));
  const clean=raw.replace(/^```(?:json)?\s*/i,"").replace(/\s*```$/,"").trim();quiz=JSON.parse(clean);if(!Array.isArray(quiz.questions)||quiz.questions.length!==count)throw Error("Số câu trả về không đúng yêu cầu.");
  quiz.questions.forEach((q,i)=>{if(typeof q.question!=="string"||!Array.isArray(q.options)||q.options.length!==4||!Number.isInteger(q.answer)||q.answer<0||q.answer>3)throw Error("Câu "+(i+1)+" không hợp lệ.");});
  const historyItem={id:globalThis.crypto?.randomUUID?.()||("quiz-"+Date.now()),title:quiz.title||subject,subject,topic,difficulty,createdAt:new Date().toISOString(),quiz,answers:{},submitted:false};
  activeQuizId=historyItem.id;
  quizHistory.unshift(historyItem);quizHistory=quizHistory.slice(0,30);
  await saveData();
  answers={};submitted=false;renderQuiz();renderQuizHistory();
 }catch(e){err.textContent=e.message;}finally{btn.disabled=false;btn.textContent="Tạo quiz";}
}
function renderQuizHistory(){
  const list=$("#quizHistoryList");if(!list)return;
  list.innerHTML=quizHistory.length?quizHistory.map(item=>`<div class="d-flex flex-wrap justify-content-between align-items-center gap-2 border-top py-2"><div class="min-w-0"><strong class="d-block">${esc(item.title||item.subject||"Bộ câu hỏi")}</strong><small class="text-secondary">${esc(item.subject||"")} · ${esc(item.topic||"Kiến thức tổng hợp")} · ${esc(item.createdAt?new Date(item.createdAt).toLocaleString("vi-VN"):"")} · ${item.submitted?`Đã làm (${Number(item.score)||0}/${item.quiz?.questions?.length||0})`:"Chưa làm"}</small></div><button class="btn btn-sm btn-outline-primary" data-load-quiz="${esc(item.id)}">Mở</button></div>`).join(""):'<p class="small text-secondary mb-0">Chưa có bộ câu hỏi đã lưu.</p>';
  list.querySelectorAll("[data-load-quiz]").forEach(button=>button.onclick=()=>{
    const item=quizHistory.find(entry=>entry.id===button.dataset.loadQuiz);
    if(!item?.quiz)return;
    quiz=item.quiz;activeQuizId=item.id;
    answers=item.answers&&typeof item.answers==="object"?{...item.answers}:{};
    submitted=Boolean(item.submitted);
    renderQuiz();window.scrollTo({top:0,behavior:"smooth"});
  });
}
function renderQuiz(){
  const area=$("#quizArea");if(!area||!quiz)return;
  area.innerHTML=`<div class="app-card"><h2 class="h5">${esc(quiz.title||"Bộ câu hỏi")}</h2>${quiz.questions.map((q,i)=>`<div class="border-top py-3"><div class="markdown-body mb-2"><strong>${i+1}.</strong>${renderMarkdown(q.question)}</div>${q.options.map((o,j)=>`<label class="d-block mb-2"><input type="radio" name="q${i}" value="${j}" ${answers[i]===j?"checked":""} ${submitted?"disabled":""}> <span class="markdown-body d-inline">${renderMarkdown(o)}</span> ${submitted&&j===q.answer?'<span class="text-success">✓ Đáp án</span>':""}</label>`).join("")}${submitted?'<p class="small text-secondary">'+esc(q.explanation||"")+'</p>':""}</div>`).join("")}<button class="btn btn-primary" id="submitQuiz" ${submitted?"disabled":""}>Nộp bài</button>${submitted?`<div class="alert alert-info mt-3">Điểm: ${quiz.questions.filter((q,i)=>answers[i]===q.answer).length}/${quiz.questions.length}</div><button class="btn btn-outline-primary" id="newQuiz">Tạo bộ khác</button>`:""}</div>`;
  renderMath(area);
  quiz.questions.forEach((q,i)=>area.querySelectorAll(`input[name="q${i}"]`).forEach(r=>r.onchange=()=>{
    answers[i]=Number(r.value);
    const record=quizHistory.find(item=>item.id===activeQuizId);
    if(record){record.answers={...answers};saveData();}
  }));
  $("#submitQuiz").onclick=async()=>{
    if(Object.keys(answers).length!==quiz.questions.length){toast("Hãy trả lời tất cả câu hỏi.");return;}
    submitted=true;
    const record=quizHistory.find(item=>item.id===activeQuizId);
    if(record){record.answers={...answers};record.submitted=true;record.score=quiz.questions.filter((q,i)=>answers[i]===q.answer).length;await saveData();renderQuizHistory();}
    renderQuiz();
  };
  if(submitted)$("#newQuiz").onclick=()=>{quiz=null;answers={};submitted=false;activeQuizId=null;render();};
}

render();
updateHomeClock();