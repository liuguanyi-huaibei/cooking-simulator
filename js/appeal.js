/* =========================================================
   灶上山河 · 用户菜谱申诉与管理端审核数据层 (js/appeal.js)
   - 默认 localStorage 零后端闭环，便于本机/GitHub Pages 立即运行
   - 预留 apiEndpoint，后续部署后端/手机 App 时填入接口地址即可无缝同步
   ========================================================= */
(function(global){
  "use strict";

  const APPEAL_CONFIG = {
    storageKey: "zao_appeals_v1",
    overrideKey: "zao_overrides_v1",
    apiEndpoint: "",       // 后续接自建服务端/Cloudflare Worker 时填写，如 "https://api.example.com/appeals"
    adminPasscode: "",     // 留空表示本机免密进入管理端；上线时可设为字符串口令
    showAdminLink: true    // 页脚是否展示「管理端审核」入口
  };

  const APPEAL_TYPES = {
    method:     { label: "做法有误",     hint: "步骤顺序、火候或工艺操作有误" },
    ingredient: { label: "配料/用量有误", hint: "缺少关键料、多料或单人用量不合理" },
    regional:   { label: "地域做法差异", hint: "当地/家乡有不同特色流派做法" },
    other:      { label: "安全/其他建议", hint: "食材处理安全提醒或其他完善建议" }
  };

  const STATUS_META = {
    pending:  { label: "待审核", cls: "ap-st-pending" },
    approved: { label: "已采纳", cls: "ap-st-approved" },
    rejected: { label: "已驳回", cls: "ap-st-rejected" }
  };

  function escapeHTML(str){
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeParse(raw, fallback){
    try{
      if(!raw) return fallback;
      const v = JSON.parse(raw);
      return v == null ? fallback : v;
    }catch(_){
      return fallback;
    }
  }

  function loadAppeals(){
    try{
      const arr = safeParse(localStorage.getItem(APPEAL_CONFIG.storageKey), []);
      return Array.isArray(arr) ? arr : [];
    }catch(_){
      return [];
    }
  }

  function saveAppeals(list){
    try{
      localStorage.setItem(APPEAL_CONFIG.storageKey, JSON.stringify(list));
      return true;
    }catch(_){
      return false;
    }
  }

  function loadOverrides(){
    try{
      const obj = safeParse(localStorage.getItem(APPEAL_CONFIG.overrideKey), {});
      return (obj && typeof obj === "object" && !Array.isArray(obj)) ? obj : {};
    }catch(_){
      return {};
    }
  }

  function saveOverrides(obj){
    try{
      localStorage.setItem(APPEAL_CONFIG.overrideKey, JSON.stringify(obj));
      return true;
    }catch(_){
      return false;
    }
  }

  function genId(){
    const now = new Date();
    const pad = n => String(n).padStart(2, "0");
    const stamp = now.getFullYear() + pad(now.getMonth()+1) + pad(now.getDate());
    const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
    return "AP-" + stamp + "-" + rand;
  }

  function fmtTime(iso){
    if(!iso) return "";
    const d = new Date(iso);
    if(isNaN(d.getTime())) return String(iso);
    const pad = n => String(n).padStart(2, "0");
    return d.getFullYear() + "-" + pad(d.getMonth()+1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
  }

  function submitAppeal(payload){
    const dishId = Number(payload.dishId);
    const type = APPEAL_TYPES[payload.type] ? payload.type : "method";
    const content = String(payload.content || "").trim();
    if(isNaN(dishId) || content.length < 4){
      throw new Error("请填写至少 4 个字的申诉说明");
    }
    const item = {
      id: genId(),
      dishId: dishId,
      dishName: String(payload.dishName || "").trim(),
      zone: String(payload.zone || "").trim(),
      zoneName: String(payload.zoneName || "").trim(),
      type: type,
      region: String(payload.region || "").trim().slice(0, 40),
      content: content.slice(0, 1200),
      author: String(payload.author || "").trim().slice(0, 40),
      status: "pending",
      reviewNote: "",
      applyPatch: null,
      createdAt: new Date().toISOString(),
      reviewedAt: null
    };
    const list = loadAppeals();
    list.unshift(item);
    if(!saveAppeals(list)) throw new Error("本地存储不可用或已满，无法保存申诉");

    // Optional async sync to remote backend if configured
    if(APPEAL_CONFIG.apiEndpoint && typeof fetch === "function"){
      fetch(APPEAL_CONFIG.apiEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(item)
      }).catch(function(){ /* local record already saved */ });
    }
    return item;
  }

  function reviewAppeal(id, decision){
    const list = loadAppeals();
    const idx = list.findIndex(x => x.id === id);
    if(idx < 0) return null;
    const item = list[idx];
    const nextStatus = STATUS_META[decision.status] ? decision.status : "pending";
    item.status = nextStatus;
    item.reviewNote = String(decision.reviewNote || "").trim().slice(0, 600);
    item.reviewedAt = nextStatus === "pending" ? null : new Date().toISOString();

    const patch = decision.applyPatch || null;
    const hasPatch = !!(patch && (
      (patch.regionalNote && patch.regionalNote.trim()) ||
      (patch.customTip && patch.customTip.trim()) ||
      (Array.isArray(patch.customSteps) && patch.customSteps.length)
    ));
    item.applyPatch = (nextStatus === "approved" && hasPatch) ? {
      regionalNote: String(patch.regionalNote || "").trim(),
      customTip: String(patch.customTip || "").trim(),
      customSteps: Array.isArray(patch.customSteps) ? patch.customSteps.map(s => String(s).trim()).filter(Boolean) : []
    } : null;

    saveAppeals(list);
    rebuildOverrides(list);

    if(APPEAL_CONFIG.apiEndpoint && typeof fetch === "function"){
      fetch(APPEAL_CONFIG.apiEndpoint + "/" + encodeURIComponent(id), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: item.status,
          reviewNote: item.reviewNote,
          applyPatch: item.applyPatch,
          reviewedAt: item.reviewedAt
        })
      }).catch(function(){});
    }
    return item;
  }

  function rebuildOverrides(list){
    const src = Array.isArray(list) ? list : loadAppeals();
    const overrides = {};
    // Process oldest -> newest so newer approved edits win on single fields, while regional notes accumulate
    const approved = src.filter(x => x.status === "approved" && x.applyPatch).slice().reverse();
    approved.forEach(item => {
      const k = String(item.dishId);
      if(!overrides[k]){
        overrides[k] = { dishId: item.dishId, dishName: item.dishName, regionalNotes: [], customTip: "", customSteps: [], appealIds: [] };
      }
      const o = overrides[k];
      o.appealIds.push(item.id);
      if(item.applyPatch.regionalNote){
        o.regionalNotes.push({
          appealId: item.id,
          region: item.region || item.zoneName || "地域补充",
          type: item.type,
          text: item.applyPatch.regionalNote,
          reviewedAt: item.reviewedAt
        });
      }
      if(item.applyPatch.customTip) o.customTip = item.applyPatch.customTip;
      if(item.applyPatch.customSteps && item.applyPatch.customSteps.length){
        o.customSteps = item.applyPatch.customSteps.slice();
      }
    });
    saveOverrides(overrides);
    return overrides;
  }

  function removeAppeal(id){
    const list = loadAppeals().filter(x => x.id !== id);
    saveAppeals(list);
    rebuildOverrides(list);
    return true;
  }

  function importAppeals(jsonText){
    const parsed = JSON.parse(String(jsonText || "").trim());
    const incoming = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.appeals) ? parsed.appeals : [parsed]);
    const list = loadAppeals();
    const existingIds = new Set(list.map(x => x.id));
    let added = 0;
    incoming.forEach(raw => {
      if(!raw || typeof raw !== "object") return;
      if(raw.dishId == null || !raw.content) return;
      const id = String(raw.id || genId());
      if(existingIds.has(id)) return;
      existingIds.add(id);
      list.unshift({
        id: id,
        dishId: Number(raw.dishId),
        dishName: String(raw.dishName || "").trim(),
        zone: String(raw.zone || "").trim(),
        zoneName: String(raw.zoneName || "").trim(),
        type: APPEAL_TYPES[raw.type] ? raw.type : "method",
        region: String(raw.region || "").trim().slice(0, 40),
        content: String(raw.content || "").trim().slice(0, 1200),
        author: String(raw.author || "").trim().slice(0, 40),
        status: STATUS_META[raw.status] ? raw.status : "pending",
        reviewNote: String(raw.reviewNote || "").trim().slice(0, 600),
        applyPatch: raw.applyPatch || null,
        createdAt: raw.createdAt || new Date().toISOString(),
        reviewedAt: raw.reviewedAt || null
      });
      added++;
    });
    saveAppeals(list);
    rebuildOverrides(list);
    return added;
  }

  function exportApprovedPatch(){
    const list = loadAppeals().filter(x => x.status === "approved");
    return {
      exportedAt: new Date().toISOString(),
      source: "灶上山河管理端审核补丁",
      count: list.length,
      approvedAppeals: list,
      overrides: loadOverrides()
    };
  }

  global.ZaoAppeal = {
    config: APPEAL_CONFIG,
    TYPES: APPEAL_TYPES,
    STATUS: STATUS_META,
    escapeHTML: escapeHTML,
    fmtTime: fmtTime,
    list: loadAppeals,
    get: function(id){ return loadAppeals().find(x => x.id === id) || null; },
    listByDish: function(dishId){ return loadAppeals().filter(x => Number(x.dishId) === Number(dishId)); },
    pendingCount: function(){ return loadAppeals().filter(x => x.status === "pending").length; },
    submit: submitAppeal,
    review: reviewAppeal,
    remove: removeAppeal,
    importJSON: importAppeals,
    getOverride: function(dishId){ return loadOverrides()[String(dishId)] || null; },
    listOverrides: loadOverrides,
    exportAll: function(){ return { exportedAt: new Date().toISOString(), appeals: loadAppeals(), overrides: loadOverrides() }; },
    exportApprovedPatch: exportApprovedPatch
  };
})(window);