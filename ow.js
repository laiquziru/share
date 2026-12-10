/*
 * 配置说明 (2026-12-10 修复版，基于 2026-11-24 境内出差增强版):
 * 1. 使用 rule 模式、fake-ip、MRS 规则集、sniffer 域名嗅探和 lazy 测速；
 *    自动测速容差默认放宽至 120ms，减少高铁/酒店弱网环境下的频繁切节点断流。
 * 2. 使用 GEOSITE 与 GEOIP 数据分类；自定义 direct.list / proxy.list 规则集
 *    指向本仓库 (laiquziru/share)，默认直连 GitHub Raw 并走 PROXY（支持可选镜像前缀）。
 *    规则顺序：direct.list → 国外 AI → Telegram → proxy.list → 广告 → GEO 分流。
 * 3. GFW、Instagram、Google、GitHub、X、YouTube、Netflix、Spotify、TikTok
 *    以及非中国学术站点走 PROXY；国外 AI 服务走 AI 连通性故障转移组 (US/SG/JP/TW，排除 HK)。
 *    默认屏蔽 YouTube 的 QUIC (UDP 443) 强制回落 TCP，可通过顶部开关控制。
 * 4. 适配境内出差默认策略：「📱 Telegram」与「🐟 漏网之鱼」首次默认走 PROXY，
 *    之后由 store-selected 记忆选择；顶部 POLICY_DEFAULTS 可一键切回 DIRECT。
 * 5. 广告与国内 HTTPDNS 规则 REJECT；局域网、私有地址与 Captive Portal 探测域名
 *    (如 captive.apple.com) 直连并跳过 Fake-IP，确保酒店/机场 Wi-Fi 认证页正常弹出。
 * 6. 国内流量通过 push.apple.com、GEOSITE apple-cn/cn 与 GEOIP cn 保底直连。
 * 7. 国内 DoH 采用 IP 形式 (223.5.5.5 / 1.12.12.12) 并以 system DNS 兜底，避免酒店/企业
 *    Wi-Fi 拦截外部 53 端口导致解析失败；代理类域名使用 #PROXY 远端 DoH。
 * 8. 自动测速组过滤信息提示类节点与 ≥2 倍率节点 (0.5x、1.5x 保留；收紧正则避免误伤
 *    HK-x2 类编号)；支持 US/JP/SG/TW/HK 五区识别并修复括号右边界。
 * 9. Tailscale (见下方 TAILSCALE 开关)：新增 Tailscale-Local 节点与 TAILNET 组，
 *    ts.net 与 100.64.0.0/10 规则置于最前；+.ts.net 的 DNS 策略也置于最前。
 * 10. 日志固定 warning；Tailscale 需要重新登录时，临时改成 info 才能在日志里看到登录链接。
 * 11. 本机回环（见下方 LOOPBACK 开关）：TUN 层把发往 10.7.0.1 的 TCP 包反射回本机，
 *     等价于 LocalDevVPN / StosVPN。要求 mihomo 内核 >= v1.19.11；仅 TCP。
 *
 * 本次修复 (2026-12-10):
 *  [F1] 国外 AI 与 Telegram 规则移到 RULE-SET,proxy 之前：proxy.list 中的 openai/claude/
 *       anthropic/gemini/telegram.org 等域名不再被 PROXY 抢先命中（PROXY→AUTO 可能选到 HK）。
 *  [F2] 「🇭🇰 HK」组 DIRECT 从第一位移到最后，避免选中该组时默认直连导致全部翻墙失效。
 *  [F3] AI 健康检查增加 expected-status: 200（仍只能判断连通性，无法识别地区封锁）。
 *  [F4] 未设置 geox-url 时补充 jsDelivr 镜像，避免国内首次下载 geodata 失败。
 *  [F5] 规则集覆盖 (LIST_OVERRIDES)：Windows/Office 更新、Windows 联网探测改回直连；
 *       可选开关把规则集里绕过广告拦截的追踪域名重新 REJECT（默认关闭）。
 *  [F6] 回环检查改为按 CIDR 计算是否覆盖 10.7.0.1，而不是只认字面 "10.0.0.0/8"。
 *  [F7] AI 图标改走 jsDelivr；DNS 策略顺序与规则顺序保持一致。
 *  [T1] Tailnet IP 段可配置 (TAILSCALE.cidrs)，可收窄到自己设备，避免误伤 CGNAT/酒店网关。
 *  [T2] TAILNET 组增加 DIRECT 备选，遇到网关在 100.x 的网络可手动应急。
 *  [T3] TUN 若收窄路由或排除了 100.64.0.0/10，自动修正，保证直接访问 100.x 能进隧道。
 *  [A1] AI_EXTRA_DOMAINS：geosite 未收录的 Google AI 域名 (ai.dev/idx.dev/cloudworkstations.dev)
 *       从 proxy.list 的 PROXY 改走「🤖 AI」组。
 *  [P1] GEOSITE/GEOIP 改用 MRS 二进制规则集 (GEO_RULES.backend)，不再加载 28MB geodata。
 *  [P2] 节点去重改用 Set，几百上千个节点时脚本本身也不再有平方级扫描。
 *  [T4] 新增 TAILSCALE.loginMode：需要重新登录时设为 true，日志临时升为 info 以显示登录链接。
 *  说明：MetaCubeX 的 geosite:private 包含 +.ts.net，因此 ts.net 跳过 fake-ip 拿真实 IP，
 *        必须依赖置顶的 "+.ts.net" → tailscale:// 策略解析，不可删除。
 */
// Tailscale 开关：目前只有手机加载本脚本。其他已装原生 Tailscale 的设备
// 若要复用本脚本，请把 enabled 改为 false，避免重复注册设备、抢占 100.64.0.0/10。
// 首次使用在日志中打开登录链接即可，不要把 auth-key 或个人 Tailnet 域名/IP 写进公开仓库。
const TAILSCALE = {
  enabled: true,
  hostname: "roam",
  // 若需固定个别 Tailnet 主机解析，请仅在本地私有副本中填写，例如：
  // hosts: { "node.tailxxxx.ts.net": "100.x.y.z" }
  hosts: {},
  // [T4] 需要重新登录时设为 true：日志升为 info，访问 Tailnet 后日志里会出现登录链接。
  // 登录成功后改回 false（info 会记录每条连接，iOS 上更费电）。
  loginMode: false,
  // [T1] 走 Tailnet 的 IP 段。所有设备已在 Tailscale 后台统一改到 100.88.66.0/24，
  // 并在策略文件 nodeAttrs 中设置 ipPool，让新设备也落在该段；
  // 100.100.100.100 为 MagicDNS (Quad100) 地址，需单独保留。
  // 只占 256 个地址，不会误伤运营商 CGNAT 或酒店/机场 Wi-Fi 网关。
  // 若改回 Tailscale 默认随机分配，请恢复为 ["100.64.0.0/10"]。
  cidrs: ["100.88.66.0/24", "100.100.100.100/32"]
};
// 本机回环开关：把 SideStore / StikDebug 需要的 10.7.0.1 在 TUN 层反射回本机。
// 不需要此功能（或内核低于 v1.19.11）时改为 false。
// SideStore 侧仍需：Settings → Connection Config → 关闭 Use Local VPN，
// Device IP 填 10.7.0.1 → Confirm → 彻底杀掉重开，否则不生效。
const LOOPBACK = { enabled: true, address: "10.7.0.1" };
// 策略默认值与测速参数（适配中国境内出差场景；出境漫游时可按需改回 "DIRECT"）：
const POLICY_DEFAULTS = {
  telegramDefault: "PROXY",
  telegramDnsViaProxy: true,
  finalDefault: "PROXY",
  autoTolerance: 120
};
// 域名嗅探与 QUIC 控制
const TRAFFIC_OPTIONS = {
  snifferEnabled: true,
  blockYoutubeQuic: true
};
// [F5] 自定义规则集覆盖：这些规则插在 RULE-SET,direct 之后、RULE-SET,proxy 之前。
// - directFixes: proxy.list 中会浪费代理流量或干扰联网探测的域名，改回直连
// - rejectTrackers: true 时把规则集中绕过广告拦截的追踪/广告域名重新 REJECT
//   （默认 false：若某个 App 依赖它们才正常工作，保持原样更安全）
// [A1] 补充进「🤖 AI」组的域名（插在 RULE-SET,proxy 之前）。
// proxy.list 中的 OpenAI / Claude / Gemini / Grok / Copilot / HuggingFace 等已由
// GEOSITE,category-ai-!cn 覆盖（已逐条核对）；以下是 geosite 未收录、但有地区限制的 Google AI 服务。
// 第三方中转/API 代理站（anyrouter、cliproxy 等）不受地区限制，保留在 PROXY。
const AI_EXTRA_DOMAINS = [
  "ai.dev",                 // Google AI Studio 短域名
  "idx.dev",                // Project IDX / Firebase Studio
  "cloudworkstations.dev"   // Firebase Studio 工作区
];
const LIST_OVERRIDES = {
  directFixes: true,
  rejectTrackers: false
};
// 自定义规则集来源
const RULE_SOURCE = {
  rawBaseUrl: "https://raw.githubusercontent.com/laiquziru/share/main",
  mirrorPrefix: ""
};
// [P1] 规则数据后端：
// - "mrs"（默认）：GEOSITE/GEOIP 全部改为 MetaCubeX 官方 MRS 二进制规则集，按需下载约 0.6MB，
//   不再加载 28MB 的 geosite.dat/geoip.dat/mmdb，启动更快、内存更低（iOS 网络扩展有内存上限）。
// - "geodata"：回退到旧写法（内核 < v1.18 不支持 MRS 时使用）。
const GEO_RULES = {
  backend: "mrs",
  mrsBaseUrl: "https://testingcf.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@meta/geo",
  interval: 86400
};
// [F4] geodata 下载镜像（仅 geodata 后端、且订阅未设置 geox-url 时生效）
const GEOX_URL = {
  geoip: "https://testingcf.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/geoip.dat",
  geosite: "https://testingcf.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/geosite.dat",
  mmdb: "https://testingcf.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/country.mmdb"
};
function buildCustomRuleProviders() {
  const buildProvider = (filename, path) => {
    const rawUrl = RULE_SOURCE.rawBaseUrl + "/" + filename;
    const useMirror = Boolean(RULE_SOURCE.mirrorPrefix);
    const provider = {
      type: "http",
      behavior: "classical",
      format: "text",
      url: useMirror ? RULE_SOURCE.mirrorPrefix + rawUrl : rawUrl,
      path: path,
      interval: 86400
    };
    if (!useMirror) {
      provider.proxy = "PROXY";
    }
    return provider;
  };
  return {
    direct: buildProvider("direct.list", "./ruleset/direct.list"),
    proxy: buildProvider("proxy.list", "./ruleset/proxy.list")
  };
}
// [F6] IPv4 CIDR 工具：判断某个 CIDR 是否覆盖给定地址
function ipv4ToInt(ip) {
  const parts = String(ip).split(".");
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const v = Number(p);
    if (v > 255) return null;
    n = n * 256 + v;
  }
  return n;
}
function cidrContainsIPv4(cidr, ip) {
  if (typeof cidr !== "string") return false;
  const [base, bitsRaw] = cidr.trim().split("/");
  const baseInt = ipv4ToInt(base);
  const ipInt = ipv4ToInt(ip);
  if (baseInt === null || ipInt === null) return false; // IPv6 / 非法写法不处理
  const bits = bitsRaw === undefined ? 32 : Number(bitsRaw);
  if (!Number.isInteger(bits) || bits < 0 || bits > 32) return false;
  if (bits === 0) return true;
  const size = Math.pow(2, 32 - bits);
  return Math.floor(baseInt / size) === Math.floor(ipInt / size);
}
// 两个 IPv4 CIDR 是否有重叠（一方包含另一方的网络地址即重叠）
function cidrOverlapIPv4(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const netA = a.trim().split("/")[0];
  const netB = b.trim().split("/")[0];
  return cidrContainsIPv4(a, netB) || cidrContainsIPv4(b, netA);
}
// 确保目标网段能进入 TUN：route-address 收窄时补上，route-exclude-address 覆盖时移除
function ensureTunRoutes(tun, cidrs, label) {
  if (Array.isArray(tun["route-address"]) && tun["route-address"].length) {
    tun["route-address"] = [...new Set(tun["route-address"].concat(cidrs))];
  }
  if (Array.isArray(tun["route-exclude-address"])) {
    const removed = [];
    tun["route-exclude-address"] = tun["route-exclude-address"].filter(entry => {
      if (cidrs.some(c => cidrOverlapIPv4(entry, c))) {
        removed.push(entry);
        return false;
      }
      return true;
    });
    if (removed.length) {
      console.error("Runestone: tun.route-exclude-address 中 " + removed.join(", ") +
        " 与 " + label + " 重叠，已移除以免流量进不了隧道");
    }
  }
  return tun;
}
function main(config) {
  try {
    // -----------------------------------------------------------------
    // 0. 前置校验与配置覆写
    // -----------------------------------------------------------------
    if (!config || typeof config !== "object" || Array.isArray(config)) {
      throw new Error("Runestone: expected a configuration object");
    }
    const currentProxies = Array.isArray(config.proxies) ? config.proxies : [];
    const currentProxyNames = currentProxies
      .map(p => (p && typeof p.name === "string" ? p.name : null))
      .filter(Boolean);
    if (!currentProxies.length) {
      throw new Error("Runestone: no materialized nodes; select node sources and use the post-merge script stage");
    }
    if (currentProxies.some(p => !p || typeof p !== "object" || typeof p.name !== "string" || !p.name.trim())) {
      throw new Error("Runestone: every node must be an object with a non-empty name");
    }
    if (new Set(currentProxyNames).size !== currentProxyNames.length) {
      throw new Error("Runestone: duplicate node names; rename conflicting nodes in the source");
    }
    const fixed = Object.assign({}, config);
    fixed.mode = "rule";
    // [P1] 规则数据引用：同一份名字同时生成规则、DNS 策略与 fake-ip-filter 的写法
    const useMrs = GEO_RULES.backend === "mrs";
    const geoProviders = {};
    const geoRef = (kind, name) => {
      if (!useMrs) {
        return kind === "site"
          ? { rule: "GEOSITE," + name, dns: "geosite:" + name }
          : { rule: "GEOIP," + name, dns: null };
      }
      const id = (kind === "site" ? "gs-" : "gi-") + name;
      if (!geoProviders[id]) {
        const dir = kind === "site" ? "geosite" : "geoip";
        geoProviders[id] = {
          type: "http",
          behavior: kind === "site" ? "domain" : "ipcidr",
          format: "mrs",
          url: GEO_RULES.mrsBaseUrl + "/" + dir + "/" + name + ".mrs",
          path: "./ruleset/" + dir + "/" + name + ".mrs",
          interval: GEO_RULES.interval
        };
      }
      return { rule: "RULE-SET," + id, dns: "rule-set:" + id };
    };
    const site = name => geoRef("site", name);
    const gip = name => geoRef("ip", name);
    if (useMrs) {
      fixed["geodata-mode"] = false;
    } else {
      fixed["geodata-mode"] = true;
      // [F4] 仅在订阅未提供时补充 geodata 镜像
      if (!fixed["geox-url"]) {
        fixed["geox-url"] = Object.assign({}, GEOX_URL);
      }
    }
    fixed.profile = Object.assign({}, config.profile, {
      "store-selected": true,
      "store-fake-ip": true
    });
    if (fixed["unified-delay"] === undefined) {
      fixed["unified-delay"] = true;
    }
    // info 会记录每条连接，iOS 上更费电；排查问题时再临时改为 info。
    // [T4] Tailscale 登录链接是 info 级别日志，loginMode 打开时临时升级，登录完记得改回 false。
    fixed["log-level"] = (TAILSCALE.enabled && TAILSCALE.loginMode) ? "info" : "warning";
    fixed.proxies = currentProxies;
    fixed["proxy-groups"] = [];
    fixed["rule-providers"] = buildCustomRuleProviders();
    delete fixed["sub-rules"];
    const aiGeosite = "category-ai-!cn";
    const telegramGroupName = "📱 Telegram";
    const proxyGeosites = [
      "instagram", "google", "github", "twitter", "youtube",
      "netflix", "spotify", "tiktok", "category-scholar-!cn", "gfw"
    ];
    const domesticDns = [
      "https://223.5.5.5/dns-query",
      "https://1.12.12.12/dns-query"
    ];
    const remoteDns = [
      "https://1.1.1.1/dns-query#PROXY",
      "https://dns.google/dns-query#PROXY"
    ];
    // AI 域名在需要本地解析时使用的远端 DNS（fake-ip 下代理域名通常由节点远端解析）。
    const aiRemoteDns = [
      "https://1.1.1.1/dns-query#PROXY"
    ];
    // [F7] 顺序与分流规则一致：direct → AI → Telegram → proxy → GEO
    const nameserverPolicy = {
      [site("private").dns]: ["system"],
      "captive.apple.com": ["system"],
      "+.captive.apple.com": ["system"],
      "rule-set:direct": domesticDns.slice(),
      [site(aiGeosite).dns]: aiRemoteDns.slice(),
      ...Object.fromEntries(AI_EXTRA_DOMAINS.map(d => ["+." + d, aiRemoteDns.slice()])),
      [site("telegram").dns]: POLICY_DEFAULTS.telegramDnsViaProxy ? remoteDns.slice() : domesticDns.slice(),
      "rule-set:proxy": remoteDns.slice()
    };
    proxyGeosites.forEach(name => {
      nameserverPolicy[site(name).dns] = remoteDns.slice();
    });
    nameserverPolicy["+.push.apple.com"] = domesticDns.slice();
    nameserverPolicy[site("apple-cn").dns] = domesticDns.slice();
    nameserverPolicy[site("cn").dns] = domesticDns.slice();
    // -----------------------------------------------------------------
    // 1. DNS 分流与域名嗅探配置
    // -----------------------------------------------------------------
    fixed.dns = Object.assign({}, config.dns, {
      enable: true,
      ipv6: false,
      "enhanced-mode": "fake-ip",
      "fake-ip-range": "198.18.0.1/16",
      "use-hosts": true,
      "use-system-hosts": true,
      "prefer-h3": false,
      "fake-ip-filter-mode": "blacklist",
      "fake-ip-filter": [
        site("private").dns,
        "*.lan", "*.local", "*.localdomain", "*.localhost", "*.home.arpa",
        "time.*.com", "ntp.*.com",
        "captive.apple.com", "+.captive.apple.com",
        "connectivitycheck.gstatic.com", "connectivitycheck.platform.hicloud.com",
        "connect.rom.miui.com",
        "+.msftconnecttest.com", "+.msftncsi.com",
        "localhost.ptlogin2.qq.com", "+.stun.*.*", "+.stun.*.*.*",
        "+.srv.nintendo.net", "+.stun.playstation.net"
      ],
      "default-nameserver": ["system", "223.5.5.5", "119.29.29.29"],
      nameserver: domesticDns.slice(),
      "proxy-server-nameserver": domesticDns.slice(),
      "direct-nameserver": domesticDns.slice(),
      "direct-nameserver-follow-policy": true,
      "respect-rules": true,
      "nameserver-policy": nameserverPolicy
    });
    delete fixed.dns.fallback;
    delete fixed.dns["fallback-filter"];
    delete fixed.dns["proxy-server-nameserver-policy"];
    if (TRAFFIC_OPTIONS.snifferEnabled) {
      fixed.sniffer = {
        enable: true,
        "force-dns-mapping": true,
        "parse-pure-ip": true,
        "override-destination": false,
        sniff: {
          HTTP: {
            ports: [80, "8080-8880"],
            "override-destination": true
          },
          TLS: {
            ports: [443, 8443]
          }
        },
        "skip-domain": [
          "Mijia Cloud",
          "+.push.apple.com",
          "captive.apple.com",
          "+.captive.apple.com",
          "+.ts.net",
          "+.lan",
          "+.local",
          "+.localdomain",
          "+.localhost",
          "+.home.arpa"
        ],
        "skip-dst-address": [
          "10.0.0.0/8",
          "100.64.0.0/10",
          "127.0.0.0/8",
          "169.254.0.0/16",
          "172.16.0.0/12",
          "192.168.0.0/16"
        ]
      };
    }
    // -----------------------------------------------------------------
    // 2. 地区识别与无效/高倍率节点过滤
    // -----------------------------------------------------------------
    const infoNodeFilter = /剩余|流量|到期|官网|群组|重置|套餐|过期|失联|测试/;
    const multiplierPatterns = [
      /(?:^|[^\d.])(\d+(?:\.\d+)?)\s*(?:x(?![a-z])|×|倍)/gi,
      /×\s*(\d+(?:\.\d+)?)/g,
      /倍率\s*[:：]?\s*(\d+(?:\.\d+)?)/g
    ];
    const isHighMultiplier = name => multiplierPatterns.some(pattern =>
      [...name.matchAll(pattern)].some(m => parseFloat(m[1]) >= 2)
    );
    const validProxyNames = currentProxyNames.filter(name =>
      !infoNodeFilter.test(name) && !isHighMultiplier(name)
    );
    const basePoolForAuto = validProxyNames.length > 0 ? validProxyNames : currentProxyNames;
    const regionGroups = [
      { key: "US", name: "🇺🇸 US", filter: /(?:^|[\s_\-(\[])(US|USA|SJC|LAX|SEA)(?:$|[\s_\-)\]])|United[ _-]?States|America|美国|美國|洛杉矶|硅谷|西雅图|圣何塞|芝加哥|达拉斯|🇺🇸/i },
      { key: "JP", name: "🇯🇵 JP", filter: /(?:^|[\s_\-(\[])(JP|JPN|NRT|KIX)(?:$|[\s_\-)\]])|Japan|Tokyo|Osaka|日本|东京|大阪|名古屋|埼玉|🇯🇵/i },
      { key: "SG", name: "🇸🇬 SG", filter: /(?:^|[\s_\-(\[])(SG|SGP|SIN)(?:$|[\s_\-)\]])|Singapore|新加坡|狮城|🇸🇬/i },
      { key: "TW", name: "🇹🇼 TW", filter: /(?:^|[\s_\-(\[])(TW|TWN|TPE)(?:$|[\s_\-)\]])|Taiwan|Taipei|台湾|臺灣|台北|高雄|台中|新北|彰化|🇹🇼/i },
      { key: "HK", name: "🇭🇰 HK", filter: /(?:^|[\s_\-(\[])(HK|HKG)(?:$|[\s_\-)\]])|Hong[ _-]?Kong|香港|港岛|九龙|新界|深港|沪港|广港|🇭🇰/i }
    ];
    const regionalNodes = {};
    const regionalAutos = [];
    regionGroups.forEach(region => {
      const matched = basePoolForAuto.filter(name => region.filter.test(name));
      if (matched.length === 0) return;
      regionalNodes[region.key] = matched;
      regionalAutos.push({ key: region.key, name: region.name + "-Auto", nodes: matched });
    });
    const autoNames = regionalAutos.map(a => a.name);
    const autoByKey = {};
    regionalAutos.forEach(a => { autoByKey[a.key] = a.name; });
    // [P2] 用 Set 去重，节点多时避免 O(n²) 的 includes 扫描
    const regionalSet = new Set();
    regionalAutos.forEach(a => a.nodes.forEach(n => regionalSet.add(n)));
    const allRegionalNodes = [...regionalSet];
    const unmatchedNodes = basePoolForAuto.filter(n => !regionalSet.has(n));
    const autoPool = allRegionalNodes.length
      ? [...allRegionalNodes, ...unmatchedNodes]
      : basePoolForAuto.slice();
    // -----------------------------------------------------------------
    // 3. 策略组
    // -----------------------------------------------------------------
    const groupIcon = {
      PROXY: "https://fastly.jsdelivr.net/gh/Koolson/Qure/IconSet/Color/Proxy.png",
      AUTO: "https://fastly.jsdelivr.net/gh/Koolson/Qure/IconSet/Color/Auto.png",
      FINAL: "https://fastly.jsdelivr.net/gh/Koolson/Qure/IconSet/Color/Final.png",
      US: "https://fastly.jsdelivr.net/gh/Koolson/Qure/IconSet/Color/United_States.png",
      JP: "https://fastly.jsdelivr.net/gh/Koolson/Qure/IconSet/Color/Japan.png",
      SG: "https://fastly.jsdelivr.net/gh/Koolson/Qure/IconSet/Color/Singapore.png",
      TW: "https://fastly.jsdelivr.net/gh/Koolson/Qure/IconSet/Color/Taiwan.png",
      HK: "https://fastly.jsdelivr.net/gh/Koolson/Qure/IconSet/Color/Hong_Kong.png",
      // [F7] 与其他图标统一走 jsDelivr
      AI: "https://fastly.jsdelivr.net/gh/laiquziru/share@main/chatgpt.png",
      TG: "https://fastly.jsdelivr.net/gh/Koolson/Qure/IconSet/Color/Telegram.png"
    };
    const healthCheck = {
      url: "https://www.gstatic.com/generate_204",
      interval: 600,
      lazy: true
    };
    // [F3] 要求 200；仍只能判断节点能否访问 ChatGPT，无法识别地区封锁。
    const aiHealthCheck = {
      url: "https://chatgpt.com/robots.txt",
      "expected-status": 200,
      interval: 600,
      lazy: true
    };
    const proxyTargets = ["AUTO"];
    if (regionalNodes.HK) {
      proxyTargets.push("🇭🇰 HK");
      if (autoByKey.HK) proxyTargets.push(autoByKey.HK);
    }
    const proxyTargetSet = new Set(proxyTargets);
    const pushTarget = name => {
      if (!proxyTargetSet.has(name)) {
        proxyTargetSet.add(name);
        proxyTargets.push(name);
      }
    };
    autoNames.forEach(name => {
      if (name !== autoByKey.HK) pushTarget(name);
    });
    currentProxyNames.forEach(pushTarget);
    fixed["proxy-groups"].push({
      name: "PROXY",
      type: "select",
      icon: groupIcon.PROXY,
      proxies: proxyTargets
    });
    fixed["proxy-groups"].push(Object.assign({
      name: "AUTO",
      type: "url-test",
      icon: groupIcon.AUTO,
      tolerance: POLICY_DEFAULTS.autoTolerance,
      proxies: autoPool.slice()
    }, healthCheck));
    if (regionalNodes.HK) {
      // [F2] DIRECT 放到最后：选中「🇭🇰 HK」时默认走 HK-Auto，而不是直连。
      fixed["proxy-groups"].push({
        name: "🇭🇰 HK",
        type: "select",
        icon: groupIcon.HK,
        proxies: [...(autoByKey.HK ? [autoByKey.HK] : []), ...regionalNodes.HK.slice(), "DIRECT"]
      });
      if (autoByKey.HK) {
        fixed["proxy-groups"].push(Object.assign({
          name: autoByKey.HK,
          type: "url-test",
          icon: groupIcon.HK,
          tolerance: POLICY_DEFAULTS.autoTolerance,
          proxies: regionalNodes.HK.slice()
        }, healthCheck));
      }
    }
    ["US", "JP", "SG", "TW"].forEach(key => {
      const matched = regionalNodes[key];
      if (!matched) return;
      fixed["proxy-groups"].push(Object.assign({
        name: autoByKey[key],
        type: "url-test",
        icon: groupIcon[key],
        tolerance: POLICY_DEFAULTS.autoTolerance,
        proxies: matched.slice()
      }, healthCheck));
    });
    const aiFallbackProxies = [];
    ["US", "SG", "JP", "TW"].forEach(key => {
      if (regionalNodes[key]) {
        aiFallbackProxies.push(autoByKey[key]);
      }
    });
    if (aiFallbackProxies.length === 0) {
      aiFallbackProxies.push("AUTO");
    }
    fixed["proxy-groups"].push(Object.assign({
      name: "🤖 AI",
      type: "fallback",
      icon: groupIcon.AI,
      proxies: aiFallbackProxies
    }, aiHealthCheck));
    const telegramTargets = POLICY_DEFAULTS.telegramDefault === "PROXY"
      ? ["PROXY", "DIRECT"]
      : ["DIRECT", "PROXY"];
    fixed["proxy-groups"].push({
      name: telegramGroupName,
      type: "select",
      icon: groupIcon.TG,
      proxies: telegramTargets
    });
    const finalTargets = POLICY_DEFAULTS.finalDefault === "PROXY"
      ? ["PROXY", "DIRECT", "AUTO", ...autoNames]
      : ["DIRECT", "PROXY", "AUTO", ...autoNames];
    fixed["proxy-groups"].push({
      name: "🐟 漏网之鱼",
      type: "select",
      icon: groupIcon.FINAL,
      proxies: finalTargets
    });
    // -----------------------------------------------------------------
    // 4. 冲突校验
    // -----------------------------------------------------------------
    const reserved = new Set([
      "DIRECT", "REJECT", "REJECT-DROP", "PASS", "PASS-RULE", "COMPATIBLE", "GLOBAL",
      ...fixed["proxy-groups"].map(g => g.name)
    ]);
    if (currentProxyNames.some(name => reserved.has(name))) {
      throw new Error("Runestone: node name conflicts");
    }
    if (fixed["proxy-groups"].some(g => Object.prototype.hasOwnProperty.call(config["proxy-providers"] || {}, g.name))) {
      throw new Error("Runestone: provider name conflicts");
    }
    const availableTargets = new Set([...reserved, ...currentProxyNames]);
    const validateTarget = (target, owner) => {
      if (target === undefined || target === "") return;
      if (typeof target !== "string" || !availableTargets.has(target)) {
        throw new Error("Runestone: " + owner + " references an unavailable proxy: " + String(target));
      }
    };
    currentProxies.forEach(proxy => {
      validateTarget(proxy["dialer-proxy"], "node " + proxy.name + " dialer-proxy");
    });
    Object.keys(fixed["proxy-providers"] || {}).forEach(name => {
      const provider = fixed["proxy-providers"][name];
      if (!provider || typeof provider !== "object" || Array.isArray(provider)) {
        throw new Error("Runestone: invalid proxy provider: " + name);
      }
      validateTarget(provider.proxy, "provider " + name + " download proxy");
      if (provider.override) {
        validateTarget(provider.override["dialer-proxy"], "provider " + name + " dialer-proxy override");
      }
    });
    // -----------------------------------------------------------------
    // 5. 分流规则
    // -----------------------------------------------------------------
    // [F5] 规则集覆盖：插在 RULE-SET,direct 之后、RULE-SET,proxy 之前
    const listOverrideRules = [];
    if (LIST_OVERRIDES.directFixes) {
      listOverrideRules.push(
        // Windows / Office 更新：国内直连有 CDN，走代理只会消耗机场流量
        "DOMAIN-SUFFIX,windowsupdate.com,DIRECT",
        "DOMAIN-SUFFIX,delivery.mp.microsoft.com,DIRECT",
        "DOMAIN-SUFFIX,dsp.mp.microsoft.com,DIRECT",
        "DOMAIN-SUFFIX,c2r.ts.cdn.office.net,DIRECT",
        // Windows 联网探测：必须直连，否则酒店 Wi-Fi 未认证时系统会误判为已联网
        "DOMAIN-SUFFIX,msftconnecttest.com,DIRECT",
        "DOMAIN-SUFFIX,msftncsi.com,DIRECT"
      );
    }
    if (LIST_OVERRIDES.rejectTrackers) {
      listOverrideRules.push(
        "DOMAIN-SUFFIX,googleadservices.com,REJECT",
        "DOMAIN,bat.bing.com,REJECT",
        "DOMAIN,siteintercept.qualtrics.com,REJECT",
        "DOMAIN-SUFFIX,amplitude.com,REJECT"
      );
    }
    fixed.rules = [
      // 1. 局域网、私有域名/IP 与 Captive Portal 探测域名直连
      site("private").rule + ",DIRECT",
      gip("private").rule + ",DIRECT,no-resolve",
      "DOMAIN,captive.apple.com,DIRECT",
      // 2. 自定义直连规则集（最高优先级，用于处理误杀/指定直连）
      "RULE-SET,direct,DIRECT",
      // 3. [F1] 国外 AI 与 Telegram 必须在 proxy.list 之前，否则会被 PROXY 抢先命中
      site(aiGeosite).rule + ",🤖 AI",
      ...AI_EXTRA_DOMAINS.map(d => "DOMAIN-SUFFIX," + d + ",🤖 AI"),
      site("telegram").rule + "," + telegramGroupName,
      gip("telegram").rule + "," + telegramGroupName + ",no-resolve",
      // 4. 规则集覆盖 + 自定义代理规则集
      ...listOverrideRules,
      "RULE-SET,proxy,PROXY",
      // 5. 广告域名与国内应用内置 HTTPDNS 拦截
      site("category-ads-all").rule + ",REJECT",
      site("category-httpdns-cn").rule + ",REJECT",
      // 6. 按需屏蔽 YouTube QUIC (UDP 443)
      ...(TRAFFIC_OPTIONS.blockYoutubeQuic
        ? ["AND,((NETWORK,UDP),(DST-PORT,443),(" + site("youtube").rule + ")),REJECT"]
        : []),
      // 7. 常用境外服务域名 -> 代理
      ...proxyGeosites.map(name => site(name).rule + ",PROXY"),
      // 8. 常用境外服务纯 IP 流量补充 -> 代理
      gip("google").rule + ",PROXY,no-resolve",
      gip("netflix").rule + ",PROXY,no-resolve",
      gip("twitter").rule + ",PROXY,no-resolve",
      // 9. Apple 国内服务、推送及国内域名/IP 保底直连
      "DOMAIN-SUFFIX,push.apple.com,DIRECT",
      site("apple-cn").rule + ",DIRECT",
      site("cn").rule + ",DIRECT",
      gip("cn").rule + ",DIRECT",
      // 10. 最终未匹配流量
      "MATCH,🐟 漏网之鱼"
    ];
    // [P1] MRS 规则集注册（与自定义 direct/proxy 规则集并存）
    Object.assign(fixed["rule-providers"], geoProviders);
    // Tailscale
    const tailnetNode = "Tailscale-Local";
    const tailnetGroup = "TAILNET";
    const proxyProviders = fixed["proxy-providers"] || {};
    if (!TAILSCALE.enabled) {
      // 已关闭：不添加任何 Tailscale 节点、规则或 DNS 策略。
    } else if ([tailnetNode, tailnetGroup].some(name =>
      availableTargets.has(name) || Object.prototype.hasOwnProperty.call(proxyProviders, name)
    )) {
      console.error("Runestone: Tailscale 未启用，节点或策略组名称冲突");
    } else {
      fixed.proxies = fixed.proxies.concat({
        name: tailnetNode,
        type: "tailscale",
        hostname: TAILSCALE.hostname,
        udp: true
      });
      // [T2] 加 DIRECT 备选：遇到网关/认证页在 100.x 的网络时，可手动切 DIRECT 应急
      fixed["proxy-groups"].push({
        name: tailnetGroup,
        type: "select",
        proxies: [tailnetNode, "DIRECT"]
      });
      if (TAILSCALE.hosts && Object.keys(TAILSCALE.hosts).length > 0) {
        fixed.hosts = Object.assign({}, fixed.hosts, TAILSCALE.hosts);
      }
      // geosite:private 包含 +.ts.net：fake-ip-filter 已通过它让 ts.net 跳过 fake-ip，
      // 解析真实 IP 时走这里的 MagicDNS；geosite:private 的 system 策略排在前面，
      // 所以这条必须置顶，否则 ts.net 会被系统 DNS 解析失败。
      fixed.dns["nameserver-policy"] = Object.assign(
        { "+.ts.net": ["tailscale://" + tailnetNode] },
        fixed.dns["nameserver-policy"]
      );
      const tailnetCidrs = (Array.isArray(TAILSCALE.cidrs) && TAILSCALE.cidrs.length)
        ? TAILSCALE.cidrs
        : ["100.64.0.0/10"];
      fixed.rules.unshift(
        "DOMAIN-SUFFIX,ts.net," + tailnetGroup,
        ...tailnetCidrs.map(c => "IP-CIDR," + c + "," + tailnetGroup + ",no-resolve")
      );
      // [T3] 直接访问 100.x 时目标是真实 IP，必须确保它能进 TUN
      if (fixed.tun && typeof fixed.tun === "object") {
        fixed.tun = ensureTunRoutes(Object.assign({}, fixed.tun), tailnetCidrs, "Tailnet 网段");
      }
    }
    // ------------------------------------------------------------
    // 6. 本机回环
    // ------------------------------------------------------------
    if (LOOPBACK.enabled) {
      const tun = Object.assign({}, fixed.tun, {
        "loopback-address": [LOOPBACK.address]
      });
      // [F6] 按 CIDR 计算：任何覆盖 10.7.0.1 的排除网段都会移除（如 10.0.0.0/8、10.7.0.0/16）
      fixed.tun = ensureTunRoutes(tun, [LOOPBACK.address + "/32"], "回环地址 " + LOOPBACK.address);
      fixed.rules.unshift("IP-CIDR," + LOOPBACK.address + "/32,DIRECT,no-resolve");
    }
    fixed.rules = [...new Set(fixed.rules)];
    return fixed;
  } catch (err) {
    console.error("Runestone 脚本执行失败，已回退至原始配置：" + err.message);
    return config;
  }
}
