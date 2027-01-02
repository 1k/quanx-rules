/*
 * antigravity-ice-clean.js (平衡版：保留 5G 直连打洞，双端压低 ICE 候选对)
 * - 响应 (pollSignalingMessages): 剔除字面量 IPv6 TURN，屏蔽对端私网/虚拟网卡 typ host（保留 createdAt 游标）
 * - 请求 (sendSignalingMessage): 本地 200 {} 拦截本机私网/虚拟网卡 typ host，防止对端候选对超 100 上限
 * 审计：无任何网络请求/外传，仅本地解析改写信令 JSON。
 */

const HOST_RE = /\btyp host\b/;

if (typeof $response !== "undefined" && $response.body) {
  try {
    const obj = JSON.parse($response.body);
    let modified = false;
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
          let tsChanged = false;
          inner.payload.turnServers = inner.payload.turnServers.map((s) => {
            if (typeof s !== "string") return s;
            try {
              const t = JSON.parse(s);
              if (Array.isArray(t.urls)) {
                const filtered = t.urls.filter(
                  (u) => typeof u === "string" && u.indexOf(":[") === -1
                );
                if (filtered.length > 0 && filtered.length !== t.urls.length) {
                  t.urls = filtered;
                  tsChanged = true;
                  return JSON.stringify(t);
                }
              }
            } catch (e) {}
            return s;
          });
          if (tsChanged) {
            msg.payload = JSON.stringify(inner);
            modified = true;
          }
        } else if (
          inner.payload_type === "candidate" &&
          inner.sender_id !== "frontend" &&
          inner.payload &&
          typeof inner.payload.candidate === "string" &&
          HOST_RE.test(inner.payload.candidate)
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
  try {
    const reqObj = JSON.parse($request.body);
    if (reqObj && typeof reqObj.payload === "string") {
      const inner = JSON.parse(reqObj.payload);
      if (
        inner &&
        typeof inner.candidate === "string" &&
        HOST_RE.test(inner.candidate)
      ) {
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
