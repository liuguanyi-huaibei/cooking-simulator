/* =========================================================
   灶上山河 · 用户菜谱申诉与管理端审核数据层 (js/appeal.js)
   - 本地试用模式：单源持久化至 localStorage (zao_appeals_v1)
   - 菜谱覆写补丁由已采纳工单实时派生，消除双份存储不一致
   - 必须绑定真实菜谱库（bindCatalog(D, ZONES) 或词法作用域 D/ZONES），菜库不可用时中止全部写入（含删除）
   - 区分「导入外部工单（不信任外部状态、统一待审并剥离补丁）」与「恢复本机备份（整批严格校验、默认拒绝菜名冲突并支持显式隔离冲突恢复、无损保留原文本与次序）」
   - 运行时冲突隔离：已存在存储中的菜名/ID 冲突记录自动暂停前台生效与补丁导出，须人工确认绑定后方可采纳
   - 乐观锁校验：review / remove 支持 expectedVersion 与 expectedDishId，防止跨标签页旧草稿覆盖新修订或串菜
   ========================================================= */
(function(global){
  "use strict";

  const APPEAL_CONFIG = {
    storageKey: "zao_appeals_v1",
    storageMode: "local",  // 当前仅本机浏览器 localStorage 试用；公网多端审核需另接带鉴权服务端
    adminPasscode: "",     // 留空表示本机免密进入管理端；公网部署请改为服务端鉴权
    showAdminLink: true    // 页脚是否展示「管理端审核」入口
  };

  const FIELD_LIMITS = {
    dishName: 80,
    zone: 32,
    zoneName: 40,
    region: 40,
    author: 40,
    content: 1200,
    reviewNote: 600,
    regionalNote: 600,
    customTip: 400,
    customStep: 500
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

  let boundDishes = null;
  let boundZones = null;

  function makeError(message, code){
    const err = new Error(message);
    if(code) err.code = code;
    return err;
  }

  function isPlainObject(v){
    return !!v && typeof v === "object" && !Array.isArray(v);
  }

  function hasOwnKey(obj, key){
    return typeof key === "string" && Object.prototype.hasOwnProperty.call(obj, key);
  }

  function escapeHTML(str){
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function bindCatalog(dishes, zones){
    if(!Array.isArray(dishes) || !dishes.length){
      throw makeError("绑定菜谱库失败：dishes 必须为非空数组", "INVALID_CATALOG");
    }
    boundDishes = dishes;
    boundZones = isPlainObject(zones) ? zones : null;
    return true;
  }

  function resolveCatalog(opts){
    if(isPlainObject(opts) && Array.isArray(opts.dishes) && opts.dishes.length){
      return opts.dishes;
    }
    if(Array.isArray(boundDishes) && boundDishes.length){
      return boundDishes;
    }
    // Classic browser <script> top-level `const D` lives in the global lexical environment, not window.D
    try{
      if(typeof D !== "undefined" && Array.isArray(D) && D.length){
        return D;
      }
    }catch(_){}
    return null;
  }

  function resolveZones(opts){
    if(isPlainObject(opts) && isPlainObject(opts.zones)){
      return opts.zones;
    }
    if(isPlainObject(boundZones)){
      return boundZones;
    }
    try{
      if(typeof ZONES !== "undefined" && isPlainObject(ZONES)){
        return ZONES;
      }
    }catch(_){}
    return null;
  }

  function requireCatalog(opts){
    const catalog = resolveCatalog(opts);
    if(!catalog){
      throw makeError("菜谱库未加载或不可用，已中止写入操作", "NO_CATALOG");
    }
    return catalog;
  }

  function getDishConflict(item, opts){
    if(!isPlainObject(item)) return null;
    const catalog = resolveCatalog(opts);
    if(!catalog) return null;
    const dishId = item.dishId;
    if(typeof dishId !== "number" || !Number.isInteger(dishId) || dishId < 0 || dishId >= catalog.length || !isPlainObject(catalog[dishId])){
      return {
        reason: "out_of_range",
        dishId: dishId,
        recordName: typeof item.dishName === "string" ? item.dishName.trim() : "",
        catalogName: ""
      };
    }
    const catalogName = typeof catalog[dishId].n === "string" ? catalog[dishId].n.trim() : "";
    const recordName = typeof item.dishName === "string" ? item.dishName.trim() : "";
    if(recordName && catalogName && recordName !== catalogName){
      return {
        reason: "name_mismatch",
        dishId: dishId,
        recordName: recordName,
        catalogName: catalogName
      };
    }
    return null;
  }

  // Strictly validate scalar integer dishId against real catalog bounds [0, catalog.length - 1]
  function parseStrictDishId(raw, catalog, label){
    if(typeof raw !== "number" || !Number.isInteger(raw)){
      throw makeError(label + "：菜品 ID 必须为整数数字（收到无效类型或值：" + JSON.stringify(raw) + "）", "INVALID_DISH_ID");
    }
    if(raw < 0 || raw >= catalog.length){
      throw makeError(label + "：菜品 ID 超出有效范围（允许 0–" + (catalog.length - 1) + "，收到 " + raw + "）", "INVALID_DISH_ID");
    }
    if(!isPlainObject(catalog[raw])){
      throw makeError(label + "：菜品 ID " + raw + " 在当前菜库中不存在", "INVALID_DISH_ID");
    }
    return raw;
  }

  function readOptionalString(val, fieldLabel, contextLabel, maxLen){
    if(val === undefined || val === null) return "";
    if(typeof val !== "string"){
      throw makeError(contextLabel + "：" + fieldLabel + "必须为字符串", "INVALID_TYPE");
    }
    const trimmed = val.trim();
    if(maxLen && trimmed.length > maxLen){
      throw makeError(contextLabel + "：" + fieldLabel + "超出 " + maxLen + " 字限制（当前 " + trimmed.length + " 字），请精简后再保存", "FIELD_TOO_LONG");
    }
    return trimmed;
  }

  function normalizePatchStrict(rawPatch, label, enforceLimits){
    if(rawPatch == null) return null;
    if(!isPlainObject(rawPatch)){
      throw makeError(label + "：applyPatch 必须为对象或 null", "INVALID_PATCH");
    }
    let regionalNote = "";
    if(rawPatch.regionalNote != null){
      if(typeof rawPatch.regionalNote !== "string"){
        throw makeError(label + "：regionalNote 必须为字符串", "INVALID_PATCH");
      }
      regionalNote = rawPatch.regionalNote.trim();
      if(enforceLimits && regionalNote.length > FIELD_LIMITS.regionalNote){
        throw makeError(label + "：地域补充/修订说明超出 " + FIELD_LIMITS.regionalNote + " 字限制（当前 " + regionalNote.length + " 字），请精简后再保存", "FIELD_TOO_LONG");
      }
    }
    let customTip = "";
    if(rawPatch.customTip != null){
      if(typeof rawPatch.customTip !== "string"){
        throw makeError(label + "：customTip 必须为字符串", "INVALID_PATCH");
      }
      customTip = rawPatch.customTip.trim();
      if(enforceLimits && customTip.length > FIELD_LIMITS.customTip){
        throw makeError(label + "：修订后火候提示超出 " + FIELD_LIMITS.customTip + " 字限制（当前 " + customTip.length + " 字），请精简后再保存", "FIELD_TOO_LONG");
      }
    }
    let customSteps = [];
    if(rawPatch.customSteps != null){
      if(!Array.isArray(rawPatch.customSteps)){
        throw makeError(label + "：customSteps 必须为字符串数组，不能为字符串或其他类型", "INVALID_PATCH");
      }
      for(let i = 0; i < rawPatch.customSteps.length; i++){
        if(typeof rawPatch.customSteps[i] !== "string"){
          throw makeError(label + "：customSteps 第 " + (i + 1) + " 项必须为字符串", "INVALID_PATCH");
        }
        const st = rawPatch.customSteps[i].trim();
        if(!st) continue;
        if(enforceLimits && st.length > FIELD_LIMITS.customStep){
          throw makeError(label + "：修订后步骤第 " + (i + 1) + " 步超出 " + FIELD_LIMITS.customStep + " 字限制（当前 " + st.length + " 字），请精简后再保存", "FIELD_TOO_LONG");
        }
        customSteps.push(st);
      }
    }
    if(!regionalNote && !customTip && !customSteps.length) return null;
    return { regionalNote: regionalNote, customTip: customTip, customSteps: customSteps };
  }

  function sanitizePatchForRead(rawPatch){
    if(!isPlainObject(rawPatch)) return null;
    const regionalNote = typeof rawPatch.regionalNote === "string" ? rawPatch.regionalNote.trim() : "";
    const customTip = typeof rawPatch.customTip === "string" ? rawPatch.customTip.trim() : "";
    const customSteps = Array.isArray(rawPatch.customSteps)
      ? rawPatch.customSteps.filter(s => typeof s === "string").map(s => s.trim()).filter(Boolean)
      : [];
    if(!regionalNote && !customTip && !customSteps.length) return null;
    return { regionalNote: regionalNote, customTip: customTip, customSteps: customSteps };
  }

  function getRecordVersion(item){
    if(!isPlainObject(item)) return "";
    const patch = item.status === "approved" ? sanitizePatchForRead(item.applyPatch) : null;
    return JSON.stringify([
      typeof item.id === "string" ? item.id : "",
      item.dishId,
      typeof item.dishName === "string" ? item.dishName : "",
      typeof item.type === "string" ? item.type : "",
      typeof item.region === "string" ? item.region : "",
      typeof item.content === "string" ? item.content : "",
      typeof item.status === "string" ? item.status : "",
      typeof item.reviewNote === "string" ? item.reviewNote : "",
      patch ? patch.regionalNote : "",
      patch ? patch.customTip : "",
      patch ? patch.customSteps : [],
      typeof item.createdAt === "string" ? item.createdAt : "",
      item.reviewedAt || null
    ]);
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
      if(!Array.isArray(arr)) return [];
      return arr.filter(isPlainObject).map(item => {
        const cleanStatus = hasOwnKey(STATUS_META, item.status) ? item.status : "pending";
        const cleanType = hasOwnKey(APPEAL_TYPES, item.type) ? item.type : "method";
        const cleanPatch = cleanStatus === "approved" ? sanitizePatchForRead(item.applyPatch) : null;
        return Object.assign({}, item, {
          dishId: (typeof item.dishId === "number" && Number.isInteger(item.dishId)) ? item.dishId : Number(item.dishId),
          type: cleanType,
          status: cleanStatus,
          applyPatch: cleanPatch
        });
      });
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

  function persistOrThrow(list, actionName){
    if(!saveAppeals(list)){
      throw makeError("本地存储不可用或空间已满，" + (actionName || "操作") + "未保存（原数据已保留）", "STORAGE_WRITE_FAILED");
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

  function parseTimestamp(iso){
    if(typeof iso !== "string" || !iso.trim()) return 0;
    const t = Date.parse(iso);
    return isNaN(t) ? 0 : t;
  }

  // Derive active overrides directly from persisted appeals.
  // Any record whose dishName conflicts with the current catalog (or whose dishId is out of range)
  // is automatically suspended from taking effect so wrong steps never leak to another dish.
  function deriveOverrides(list, opts){
    const src = Array.isArray(list) ? list : loadAppeals();
    const approved = [];
    for(let i = 0; i < src.length; i++){
      const item = src[i];
      if(!item || item.status !== "approved") continue;
      if(getDishConflict(item, opts)) continue;
      const patch = sanitizePatchForRead(item.applyPatch);
      if(!patch) continue;
      approved.push({
        item: item,
        patch: patch,
        idx: i,
        revTs: parseTimestamp(item.reviewedAt)
      });
    }
    approved.sort((a, b) => {
      if(a.revTs !== b.revTs) return a.revTs - b.revTs;
      return b.idx - a.idx;
    });

    const overrides = {};
    approved.forEach(entry => {
      const item = entry.item;
      const patch = entry.patch;
      const k = String(item.dishId);
      if(!overrides[k]){
        overrides[k] = {
          dishId: item.dishId,
          dishName: item.dishName,
          regionalNotes: [],
          customTip: "",
          customSteps: [],
          appealIds: []
        };
      }
      const o = overrides[k];
      o.appealIds.push(item.id);
      if(patch.regionalNote){
        o.regionalNotes.push({
          appealId: item.id,
          region: item.region || item.zoneName || "地域补充",
          type: item.type,
          text: patch.regionalNote,
          reviewedAt: item.reviewedAt
        });
      }
      if(patch.customTip) o.customTip = patch.customTip;
      if(patch.customSteps && patch.customSteps.length){
        o.customSteps = patch.customSteps.slice();
      }
    });
    return overrides;
  }

  function checkOptimisticLock(curItem, opts, actionLabel){
    if(!isPlainObject(opts)) return;
    if(opts.expectedDishId !== undefined){
      if(curItem.dishId !== opts.expectedDishId ||
         (opts.expectedDishName !== undefined && (curItem.dishName || "") !== opts.expectedDishName)){
        throw makeError(
          "工单 " + curItem.id + " 的目标菜品已变更为「" + (curItem.dishName || ("ID " + curItem.dishId)) + "（ID " + curItem.dishId + "）」，已中止" + actionLabel + "以防串改其他菜品",
          "CONFLICT_DISH"
        );
      }
    }
    if(opts.expectedVersion !== undefined){
      const curVersion = getRecordVersion(curItem);
      if(curVersion !== opts.expectedVersion){
        throw makeError(
          "工单 " + curItem.id + " 已被其他标签页或操作更新，当前表单基于旧版本，已暂停" + actionLabel + "；请先核对最新内容",
          "CONFLICT_VERSION"
        );
      }
    }
  }

  function submitAppeal(payload, opts){
    if(!isPlainObject(payload)) throw makeError("提交参数无效", "INVALID_PAYLOAD");
    const catalog = requireCatalog(opts);
    const zones = resolveZones(opts);
    const dishId = parseStrictDishId(payload.dishId, catalog, "提交申诉");
    const dRef = catalog[dishId];

    if(payload.type != null && !hasOwnKey(APPEAL_TYPES, payload.type)){
      throw makeError("申诉类型无效", "INVALID_TYPE");
    }
    const type = payload.type != null ? payload.type : "method";
    const content = readOptionalString(payload.content, "申诉说明", "提交申诉", FIELD_LIMITS.content);
    if(content.length < 4){
      throw makeError("请填写至少 4 个字的申诉说明", "INVALID_CONTENT");
    }
    const region = readOptionalString(payload.region, "所属地域/流派", "提交申诉", FIELD_LIMITS.region);
    const author = readOptionalString(payload.author, "称呼/参考依据", "提交申诉", FIELD_LIMITS.author);
    const dishName = readOptionalString(payload.dishName, "菜品名称", "提交申诉", FIELD_LIMITS.dishName) || dRef.n;
    const zone = readOptionalString(payload.zone, "菜系代码", "提交申诉", FIELD_LIMITS.zone) || dRef.z;
    const zName = zones && hasOwnKey(zones, zone) ? zones[zone].name : "";
    const zoneName = readOptionalString(payload.zoneName, "菜系名称", "提交申诉", FIELD_LIMITS.zoneName) || zName;

    const item = {
      id: genId(),
      dishId: dishId,
      dishName: dishName,
      zone: zone,
      zoneName: zoneName,
      type: type,
      region: region,
      content: content,
      author: author,
      status: "pending",
      reviewNote: "",
      applyPatch: null,
      createdAt: new Date().toISOString(),
      reviewedAt: null
    };
    const nextList = [item].concat(loadAppeals());
    persistOrThrow(nextList, "申诉提交");
    return item;
  }

  function reviewAppeal(id, decision, opts){
    if(typeof id !== "string" || !id.trim()) throw makeError("工单号无效", "INVALID_ID");
    if(!isPlainObject(decision)) throw makeError("审核参数无效", "INVALID_DECISION");
    const catalog = requireCatalog(opts);
    const zones = resolveZones(opts);

    const list = loadAppeals();
    const idx = list.findIndex(x => x.id === id);
    if(idx < 0) throw makeError("未找到对应工单：" + id, "NOT_FOUND");
    const curItem = list[idx];

    checkOptimisticLock(curItem, opts, "审核保存");

    if(!hasOwnKey(STATUS_META, decision.status)){
      throw makeError("无效的审核状态：" + JSON.stringify(decision.status), "INVALID_STATUS");
    }

    const nextStatus = decision.status;
    const conflict = getDishConflict(curItem, opts);
    let nextDishName = curItem.dishName;
    let nextZone = curItem.zone;
    let nextZoneName = curItem.zoneName;

    if(nextStatus === "approved" && conflict){
      if(conflict.reason === "out_of_range"){
        throw makeError("该工单菜品 ID " + conflict.dishId + " 已超出当前菜库范围，无法采纳生效，请驳回或删除", "CONFLICT_BINDING");
      }
      if(!decision.confirmDishBinding){
        throw makeError(
          "该工单菜名「" + conflict.recordName + "」与当前菜库 ID " + conflict.dishId + "「" + conflict.catalogName + "」冲突，请先勾选确认绑定到当前菜品后再采纳",
          "CONFLICT_BINDING"
        );
      }
      const dRef = catalog[conflict.dishId];
      nextDishName = dRef.n;
      nextZone = dRef.z || nextZone;
      nextZoneName = (zones && hasOwnKey(zones, nextZone)) ? zones[nextZone].name : nextZoneName;
    }

    const reviewNote = readOptionalString(decision.reviewNote, "审核意见", "审核保存", FIELD_LIMITS.reviewNote);
    const applyPatch = nextStatus === "approved"
      ? normalizePatchStrict(decision.applyPatch, "审核保存", true)
      : null;

    const updated = Object.assign({}, curItem, {
      dishName: nextDishName,
      zone: nextZone,
      zoneName: nextZoneName,
      status: nextStatus,
      reviewNote: reviewNote,
      applyPatch: applyPatch,
      reviewedAt: nextStatus === "pending" ? null : new Date().toISOString()
    });

    const nextList = list.slice();
    nextList[idx] = updated;
    persistOrThrow(nextList, "审核保存");
    return updated;
  }

  function removeAppeal(id, opts){
    requireCatalog(opts);
    const list = loadAppeals();
    const idx = list.findIndex(x => x.id === id);
    if(idx < 0) throw makeError("未找到要删除的工单：" + id, "NOT_FOUND");
    checkOptimisticLock(list[idx], opts, "删除工单");
    const nextList = list.slice(0, idx).concat(list.slice(idx + 1));
    persistOrThrow(nextList, "删除工单");
    return true;
  }

  function parseIncomingArray(jsonText, allowSingle){
    let parsed;
    try{
      parsed = JSON.parse(String(jsonText || "").trim());
    }catch(_){
      throw makeError("JSON 格式无法解析，请检查括号与引号", "INVALID_JSON");
    }
    if(Array.isArray(parsed)) return parsed;
    if(isPlainObject(parsed) && Array.isArray(parsed.appeals)) return parsed.appeals;
    if(allowSingle && isPlainObject(parsed)) return [parsed];
    throw makeError("未识别的数据结构：请提供工单对象、工单数组或备份对象（含 appeals 数组）", "INVALID_SCHEMA");
  }

  // Mode 1: Import untrusted external tickets.
  // Strictly validates dishId & type against real catalog BEFORE persisting;
  // deliberately ignores any incoming status/reviewNote/applyPatch and forces status='pending'.
  function importExternal(jsonText, opts){
    const catalog = requireCatalog(opts);
    const zones = resolveZones(opts);
    const incoming = parseIncomingArray(jsonText, true);
    if(!incoming.length) throw makeError("导入内容为空，没有可处理的工单", "EMPTY_BATCH");

    const currentList = loadAppeals();
    const existingIds = new Set(currentList.map(x => x.id));
    const batchIds = new Set();
    const toAdd = [];
    const conflicts = [];
    let skipped = 0;

    for(let i = 0; i < incoming.length; i++){
      const raw = incoming[i];
      const label = "第 " + (i + 1) + " 条工单";
      if(!isPlainObject(raw)) throw makeError(label + "必须为 JSON 对象", "INVALID_ITEM");

      const dishId = parseStrictDishId(raw.dishId, catalog, label);
      const dRef = catalog[dishId];

      if(raw.id !== undefined && raw.id !== null){
        if(typeof raw.id !== "string" || !raw.id.trim() || raw.id.trim().length > 64){
          throw makeError(label + "：工单号 id 必须为 1–64 字符的非空字符串", "INVALID_ID");
        }
      }
      const id = (typeof raw.id === "string" && raw.id.trim()) ? raw.id.trim() : genId();

      if(raw.type !== undefined){
        if(!hasOwnKey(APPEAL_TYPES, raw.type)){
          throw makeError(label + "：申诉类型非法（" + JSON.stringify(raw.type) + "）", "INVALID_TYPE");
        }
      }
      const type = raw.type !== undefined ? raw.type : "method";

      const content = readOptionalString(raw.content, "申诉说明", label, FIELD_LIMITS.content);
      if(content.length < 4){
        throw makeError(label + "：缺少有效申诉说明（至少 4 个字）", "INVALID_CONTENT");
      }
      const rawDishName = readOptionalString(raw.dishName, "菜品名称", label, FIELD_LIMITS.dishName);
      const rawZone = readOptionalString(raw.zone, "菜系代码", label, FIELD_LIMITS.zone);
      const rawZoneName = readOptionalString(raw.zoneName, "菜系名称", label, FIELD_LIMITS.zoneName);
      const region = readOptionalString(raw.region, "所属地域/流派", label, FIELD_LIMITS.region);
      const author = readOptionalString(raw.author, "称呼/参考依据", label, FIELD_LIMITS.author);

      if(raw.createdAt !== undefined && raw.createdAt !== null && typeof raw.createdAt !== "string"){
        throw makeError(label + "：createdAt 必须为时间字符串", "INVALID_TYPE");
      }

      if(existingIds.has(id) || batchIds.has(id)){
        skipped++;
        continue;
      }
      batchIds.add(id);

      if(rawDishName && rawDishName !== dRef.n){
        conflicts.push({ id: id, dishId: dishId, incomingName: rawDishName, catalogName: dRef.n });
      }

      const zCode = rawZone || dRef.z || "";
      const zName = rawZoneName || (zones && hasOwnKey(zones, dRef.z) ? zones[dRef.z].name : "");

      toAdd.push({
        id: id,
        dishId: dishId,
        dishName: rawDishName || dRef.n,
        zone: zCode,
        zoneName: zName,
        type: type,
        region: region,
        content: content,
        author: author,
        status: "pending",     // 外部导入不信任传入状态，强制转为待审核
        reviewNote: "",        // 清空外部审核意见
        applyPatch: null,      // 剥离外部补丁，严禁跳过本机复核
        createdAt: (typeof raw.createdAt === "string" && parseTimestamp(raw.createdAt)) ? raw.createdAt : new Date().toISOString(),
        reviewedAt: null
      });
    }

    if(toAdd.length){
      const nextList = toAdd.concat(currentList);
      persistOrThrow(nextList, "导入外部工单");
    }
    return { added: toAdd.length, skipped: skipped, conflicts: conflicts };
  }

  // Mode 2: Restore trusted local backup (exported by exportAll()).
  // Validates EVERY item strictly against real catalog BEFORE touching storage;
  // by default rejects the entire batch if any record's dishName conflicts with catalog[dishId].n;
  // with explicit quarantineConflicts:true, restores losslessly in exact order while conflicting records remain isolated.
  function restoreBackup(jsonText, options){
    const opts = isPlainObject(options) ? options : {};
    const catalog = requireCatalog(opts);
    const zones = resolveZones(opts);
    const replace = !!opts.replace;
    const quarantineConflicts = !!opts.quarantineConflicts;
    const incoming = parseIncomingArray(jsonText, false);
    if(!incoming.length){
      throw makeError("备份数据为空，没有可恢复的工单记录", "EMPTY_BATCH");
    }

    const validated = [];
    const seenIds = new Set();
    const conflicts = [];

    for(let i = 0; i < incoming.length; i++){
      const raw = incoming[i];
      const label = "备份第 " + (i + 1) + " 条";
      if(!isPlainObject(raw)) throw makeError(label + "必须为 JSON 对象", "INVALID_ITEM");

      if(typeof raw.id !== "string" || !raw.id.trim() || raw.id.trim().length > 64){
        throw makeError(label + "缺少合法工单号 id", "INVALID_ID");
      }
      const id = raw.id.trim();
      if(seenIds.has(id)){
        throw makeError(label + "工单号重复：" + id, "DUPLICATE_ID");
      }
      seenIds.add(id);

      const dishId = parseStrictDishId(raw.dishId, catalog, label);
      const dRef = catalog[dishId];

      if(!hasOwnKey(APPEAL_TYPES, raw.type)){
        throw makeError(label + "：申诉类型非法（" + JSON.stringify(raw.type) + "）", "INVALID_TYPE");
      }
      if(!hasOwnKey(STATUS_META, raw.status)){
        throw makeError(label + "：审核状态非法（" + JSON.stringify(raw.status) + "）", "INVALID_STATUS");
      }
      if(typeof raw.content !== "string" || !raw.content.trim()){
        throw makeError(label + "：缺少有效申诉内容 content", "INVALID_CONTENT");
      }

      // Preserve complete original text on backup restore (no maxLen truncation!)
      const rawDishName = readOptionalString(raw.dishName, "菜品名称", label, 0);
      const rawZone = readOptionalString(raw.zone, "菜系代码", label, 0);
      const rawZoneName = readOptionalString(raw.zoneName, "菜系名称", label, 0);
      const region = readOptionalString(raw.region, "所属地域/流派", label, 0);
      const author = readOptionalString(raw.author, "称呼/参考依据", label, 0);
      const reviewNote = readOptionalString(raw.reviewNote, "审核意见", label, 0);

      if(raw.createdAt !== undefined && raw.createdAt !== null && typeof raw.createdAt !== "string"){
        throw makeError(label + "：createdAt 必须为时间字符串", "INVALID_TYPE");
      }
      if(raw.reviewedAt !== undefined && raw.reviewedAt !== null && typeof raw.reviewedAt !== "string"){
        throw makeError(label + "：reviewedAt 必须为时间字符串或 null", "INVALID_TYPE");
      }

      let applyPatch = null;
      if(raw.applyPatch != null){
        if(raw.status !== "approved"){
          throw makeError(label + "：状态为 " + raw.status + " 时不得携带生效补丁 applyPatch", "INVALID_PATCH");
        }
        applyPatch = normalizePatchStrict(raw.applyPatch, label, false);
      }

      if(rawDishName && rawDishName !== dRef.n){
        conflicts.push({ id: id, dishId: dishId, incomingName: rawDishName, catalogName: dRef.n, status: raw.status });
      }

      const zCode = rawZone || dRef.z || "";
      const zName = rawZoneName || (zones && hasOwnKey(zones, dRef.z) ? zones[dRef.z].name : "");

      validated.push({
        id: id,
        dishId: dishId,
        dishName: rawDishName || dRef.n,
        zone: zCode,
        zoneName: zName,
        type: raw.type,
        region: region,
        content: raw.content.trim(),
        author: author,
        status: raw.status,
        reviewNote: reviewNote,
        applyPatch: applyPatch,
        createdAt: (typeof raw.createdAt === "string" && parseTimestamp(raw.createdAt)) ? raw.createdAt : new Date().toISOString(),
        reviewedAt: (raw.status === "pending") ? null : ((typeof raw.reviewedAt === "string" && parseTimestamp(raw.reviewedAt)) ? raw.reviewedAt : null)
      });
    }

    // Default strict mode: reject entire backup batch if any record's dishName mismatches the current catalog.
    // Only when caller explicitly passes quarantineConflicts:true, persist with conflicting records kept isolated.
    if(conflicts.length && !quarantineConflicts){
      const detail = conflicts.slice(0, 3).map(c => c.id + "（ID " + c.dishId + "：备份为「" + c.incomingName + "」，当前菜库为「" + c.catalogName + "」）").join("；");
      const more = conflicts.length > 3 ? (" 等共 " + conflicts.length + " 条") : "";
      const err = makeError("备份恢复已中止：发现菜名与当前菜库 ID 冲突——" + detail + more + "。本机原记录未变动，请核对版本或明确确认隔离冲突后再恢复", "CONFLICT_DISH_NAME");
      err.conflicts = conflicts.slice();
      err.normalCount = validated.length - conflicts.length;
      throw err;
    }

    const conflictIdSet = new Set(conflicts.map(c => c.id));
    let nextList;
    let added = 0;
    let skipped = 0;
    let restoredNormal = 0;
    let quarantinedAdded = 0;
    if(replace){
      nextList = validated;
      added = validated.length;
      quarantinedAdded = conflicts.length;
      restoredNormal = validated.length - conflicts.length;
    }else{
      const currentList = loadAppeals();
      const existingIds = new Set(currentList.map(x => x.id));
      const newItems = [];
      validated.forEach(item => {
        if(existingIds.has(item.id)) skipped++;
        else{
          newItems.push(item);
          if(conflictIdSet.has(item.id)) quarantinedAdded++;
          else restoredNormal++;
        }
      });
      nextList = currentList.concat(newItems);
      added = newItems.length;
    }

    persistOrThrow(nextList, "恢复本机备份");
    return {
      added: added,
      skipped: skipped,
      total: nextList.length,
      replaced: replace,
      restoredNormal: restoredNormal,
      quarantined: conflicts.length,
      quarantinedAdded: quarantinedAdded,
      conflicts: conflicts.slice()
    };
  }

  function exportAll(opts){
    const appeals = loadAppeals();
    const conflictIds = appeals.filter(x => !!getDishConflict(x, opts)).map(x => x.id);
    return {
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      source: "灶上山河本机备份",
      conflictCount: conflictIds.length,
      conflictIds: conflictIds,
      appeals: appeals,
      overrides: deriveOverrides(appeals, opts)
    };
  }

  function exportApprovedPatch(opts){
    const appeals = loadAppeals();
    const skippedConflictIds = [];
    const list = appeals.filter(x => {
      if(x.status !== "approved") return false;
      if(getDishConflict(x, opts)){
        skippedConflictIds.push(x.id);
        return false;
      }
      return true;
    });
    return {
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      source: "灶上山河管理端审核补丁",
      count: list.length,
      skippedConflictIds: skippedConflictIds,
      approvedAppeals: list,
      overrides: deriveOverrides(appeals, opts)
    };
  }

  global.ZaoAppeal = {
    config: APPEAL_CONFIG,
    LIMITS: FIELD_LIMITS,
    TYPES: APPEAL_TYPES,
    STATUS: STATUS_META,
    bindCatalog: bindCatalog,
    getVersion: getRecordVersion,
    getConflict: getDishConflict,
    escapeHTML: escapeHTML,
    fmtTime: fmtTime,
    list: loadAppeals,
    get: function(id){ return loadAppeals().find(x => x.id === id) || null; },
    listByDish: function(dishId){ return loadAppeals().filter(x => Number(x.dishId) === Number(dishId)); },
    pendingCount: function(){ return loadAppeals().filter(x => x.status === "pending").length; },
    submit: submitAppeal,
    review: reviewAppeal,
    remove: removeAppeal,
    importExternal: importExternal,
    restoreBackup: restoreBackup,
    importJSON: function(jsonText, opts){ return importExternal(jsonText, opts).added; },
    getOverride: function(dishId, opts){ return deriveOverrides(null, opts)[String(dishId)] || null; },
    listOverrides: function(opts){ return deriveOverrides(null, opts); },
    exportAll: exportAll,
    exportApprovedPatch: exportApprovedPatch
  };
})(window);