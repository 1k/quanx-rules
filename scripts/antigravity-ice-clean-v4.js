/*
 * antigravity-ice-clean-v4.js (平衡版：保留 5G 直连打洞 + 保留同局域网 home 直连 + 只留 TCP TURN)
 * - initiateMeshSession / pollSignalingMessages (response):
 *     1) turnServers 剔除 IPv6 字面量与会触发系统 AAAA 的 rt.turns.goog，仅保留纯 IPv4 74.125.x TCP TURN（抗晚高峰移动 UDP 丢包、SEL01 原生 TCP 转发，双兜底）
 *     2) signalingTimeoutMs 从 15000 放宽至 30000，避免并发连接被过早掐断
 *     3) 屏蔽对端非 192.168.1.x 的私网/虚拟网卡 typ host（改 payload_type 保留 createdAt 游标）
 * - sendSignalingMessage (request):
 *     本地 200 {} 拦截本机非 192.168.1.x UDP 的 typ host 及任何 IPv6 raddr relay
 */

const HOST_RE = /\btyp host\b/;
const V6_RADDR_RE = /\braddr\s+[0-9a-fA-F]*:[0-9a-fA-F:]+/;

function shouldDropHost(cand) {
  if (!HOST_RE.test(cand)) return false;
  // 保留家里同局域网 UDP host（确保连 home 192.168.1.30 瞬连）
  if (cand.indexOf(" 192.168.1.") !== -1 && cand.indexOf(" udp ") !== -1) {
    return false;
  }
  return true;
}

function cleanTurnServers(arr) {
  let changed = false;
  const out = arr.map((s) => {
    if (typeof s !== "string") return s;
    try {
      const t = JSON.parse(s);
      if (Array.isArray(t.urls)) {
        // 1) 首选：仅保留纯 IPv4 字面量 TCP TURN（抗晚高峰移动 UDP 丢包 + SEL01 原生 TCP 转发最稳）
        let filtered = t.urls.filter(
          (u) =>
            typeof u === "string" &&
            u.indexOf(":[") === -1 &&
            u.indexOf("rt.turns.goog") === -1 &&
            u.indexOf("transport=tcp") !== -1
        );
        // 2) 兜底 A：若无纯 IPv4 TCP，则回退保留纯 IPv4（含 UDP）
        if (filtered.length === 0) {
          filtered = t.urls.filter(
            (u) =>
              typeof u === "string" &&
              u.indexOf(":[") === -1 &&
              u.indexOf("rt.turns.goog") === -1
          );
        }
        // 3) 兜底 B：至少剔除 IPv6 字面量
        if (filtered.length === 0) {
          filtered = t.urls.filter(
            (u) => typeof u === "string" && u.indexOf(":[") === -1
          );
        }
        if (filtered.length > 0 && filtered.length !== t.urls.length) {
          t.urls = filtered;
          changed = true;
          return JSON.stringify(t);
        }
      }
    } catch (e) {}
    return s;
  });
  return { out, changed };
}

if (typeof $response !== "undefined" && $response.body) {
  try {
    const obj = JSON.parse($response.body);
    let modified = false;

    // 1. initiateMeshSession 顶层响应
    if (obj && Array.isArray(obj.turnServers)) {
      const res = cleanTurnServers(obj.turnServers);
      if (res.changed) {
        obj.turnServers = res.out;
        modified = true;
      }
      if (obj.signalingTimeoutMs) {
        obj.signalingTimeoutMs =
          typeof obj.signalingTimeoutMs === "string" ? "30000" : 30000;
        modified = true;
      }
    }

    // 2. pollSignalingMessages 响应
    if (obj && Array.isArray(obj.messages)) {
      for (let i = 0; i < obj.messages.length; i++) {
        const msg = obj.messages[i];
        if (!msg || typeof msg.payload !== "string") continue;
        let inner;
        try {
          inner = JSON.parse(msg.payload);
        } catch (e) {
          continue;
        }
        if (
          inner.payload_type === "ice_config" &&
          inner.payload &&
          Array.isArray(inner.payload.turnServers)
        ) {
          const res = cleanTurnServers(inner.payload.turnServers);
          if (res.changed) {
            inner.payload.turnServers = res.out;
            modified = true;
          }
          if (inner.payload.signalingTimeoutMs) {
            inner.payload.signalingTimeoutMs = 30000;
            modified = true;
          }
          if (modified) {
            msg.payload = JSON.stringify(inner);
          }
        } else if (
          inner.payload_type === "candidate" &&
          inner.sender_id !== "frontend" &&
          inner.payload &&
          typeof inner.payload.candidate === "string" &&
          shouldDropHost(inner.payload.candidate)
        ) {
          inner.payload_type = "ignored_host";
          msg.payload = JSON.stringify(inner);
          modified = true;
        }
      }
    }
    $done(modified ? { body: JSON.stringify(obj) } : {});
  } catch (e) {
    $done({});
  }
} else if (typeof $request !== "undefined" && $request.body) {
  // 3. sendSignalingMessage 请求
  try {
    const reqObj = JSON.parse($request.body);
    if (reqObj && typeof reqObj.payload === "string") {
      const inner = JSON.parse(reqObj.payload);
      const cand = inner && typeof inner.candidate === "string" ? inner.candidate : "";
      if (cand && (shouldDropHost(cand) || V6_RADDR_RE.test(cand))) {
        $done({
          status: "HTTP/1.1 200 OK",
          headers: { "Content-Type": "application/json" },
          body: "{}"
        });
      } else {
        $done({});
      }
    } else {
      $done({});
    }
  } catch (e) {
    $done({});
  }
} else {
  $done({});
}
