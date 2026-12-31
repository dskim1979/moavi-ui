export const overviewStyles = `
.moavi-net{
 color-scheme:light;--page:#f2f5fa;--paper:#fff;--soft:#f7f9fd;--map:#fafcff;--grid:#dce4f1;
 --text:#15243e;--muted:#53647e;--faint:#65758e;--border:#dce3ef;--line:#c7d2e3;
 --primary:#1b5adc;--blue:#154fc5;--pale:#edf4ff;--red:#c92540;--redbg:#fff0f1;--green:#067555;--greenbg:#e5f8f1;--orange:#a55006;--orangebg:#fff5e6;--purple:#7142c5;--purplebg:#f2edff;
 --denied:#d42c47;--allow:#0caa78;--block:#3479e2;--warn:#ec8a18;--risk:#ed425a;--aqua:#009689;--shadow:0 1px 3px #162b5007;--gap:16px;--edge:clamp(18px,1.85vw,40px);--head:56px;--hero:clamp(520px,calc(100vh - 376px),670px);
 --zone0:#2766d8;--zone1:#008572;--zone2:#8154ca;--zone3:#4b72c1;--zone4:#127aa6;--zone5:#008c84;--zone6:#4d6de0;--zone7:#7852ba;--zone8:#62738e;
}
.moavi-net[data-theme="dark"]{
 color-scheme:dark;--page:#091327;--paper:#121f39;--soft:#172743;--map:#101d35;--grid:#263956;--text:#edf3ff;--muted:#b6c6de;--faint:#9eaecb;--border:#2c405f;--line:#435a7a;--primary:#2667ea;--blue:#8cbaff;--pale:#1a345f;--red:#ff8a97;--redbg:#3c2235;--green:#60e2b8;--greenbg:#123a38;--orange:#ffc173;--orangebg:#392b21;--purple:#c4a2ff;--purplebg:#312755;
 --denied:#ff7186;--allow:#38d7a5;--block:#6ba6ff;--warn:#ffab42;--risk:#ff6f7f;--aqua:#3ed6be;
 --zone0:#71a6ff;--zone1:#40d5b5;--zone2:#b598ff;--zone3:#8ab2fd;--zone4:#67cbf5;--zone5:#43d4c8;--zone6:#90a9ff;--zone7:#c7a8ff;--zone8:#a1b5d5;
}
.moavi-net *{box-sizing:border-box}
.moavi-net,.moavi-net button,.moavi-net select,.moavi-net input{font:inherit;letter-spacing:-.015em;color:var(--text);font-variant-numeric:tabular-nums}
.moavi-net{word-break:keep-all;overflow-wrap:anywhere}
.moavi-net h1,.moavi-net h2,.moavi-net h3,.moavi-net p{margin:0}
.moavi-net h1{font-size:24px;letter-spacing:-.045em}.moavi-net h2{font-size:16px;letter-spacing:-.03em}.moavi-net h3{font-size:14px}.moavi-net small,.moavi-net .small{font-size:12px}
.moavi-net svg{display:block}.moavi-net svg.ico{flex:none;display:inline-block;vertical-align:middle}
.moavi-net button,.moavi-net select{cursor:pointer}.moavi-net button{display:inline-flex;align-items:center;justify-content:center;gap:6px;color:inherit;font-weight:600;background:none;border:0;padding:0}
.moavi-net button:disabled{opacity:.57;cursor:default}.moavi-net button:not(:disabled):hover{filter:brightness(.96)}
.moavi-net :focus:not(:focus-visible){outline:none}
.moavi-net :focus-visible{outline:2px solid var(--blue);outline-offset:2px}
.moavi-net [hidden]{display:none!important}
.moavi-net :is(.row,.between,.title,.btn,.cap,.tag,.controls,.legend,.inline,.entry,.stage){display:flex;align-items:center;gap:8px}
.moavi-net .between,.moavi-net .cap{justify-content:space-between}
.moavi-net .grow{flex:1;min-width:0}.moavi-net .wrap{flex-wrap:wrap}.moavi-net .end{margin-left:auto}.moavi-net .muted{color:var(--muted)}.moavi-net .bold{font-weight:700}
.moavi-net .blue,.moavi-net .link{color:var(--blue)}.moavi-net .red{color:var(--red)}.moavi-net .green{color:var(--green)}.moavi-net .orange{color:var(--orange)}.moavi-net .purple{color:var(--purple)}
.moavi-net .link{font-size:13px;gap:4px}.moavi-net .link:hover{text-decoration:underline}
.moavi-net .dot{width:7px;height:7px;display:inline-block;flex:none;border-radius:50%;background:currentColor}
.moavi-net .btn,.moavi-net select,.moavi-net input:not([type=checkbox]){border:1px solid var(--line);background:var(--paper);border-radius:6px;padding:0 12px;min-height:34px;font-size:13px}
.moavi-net .btn{display:inline-flex;gap:6px;white-space:nowrap}
.moavi-net .btn:hover:not(:disabled){background:var(--soft);border-color:var(--faint)}
.moavi-net .btn.primary,.moavi-net .sel button.on,.moavi-net .btn.primary:hover{background:var(--primary);border-color:var(--primary);color:white}
.moavi-net .btn.primary:hover{filter:brightness(.92)}
.moavi-net .btn.sm{min-height:29px;padding:0 9px;font-size:12px}
.moavi-net .danger{color:var(--red);border-color:color-mix(in srgb,var(--risk) 45%,var(--paper))}
.moavi-net .iconbtn{width:32px;height:32px;border-radius:6px;color:var(--muted);flex:none}
.moavi-net .iconbtn:hover{background:var(--page);color:var(--blue)}
.moavi-net .tag{width:fit-content;gap:5px;font-size:12px;font-weight:bold;border-radius:5px;background:var(--soft);padding:3px 7px;white-space:nowrap}
.moavi-net .tag.red,.moavi-net .symbol.red{background:var(--redbg)}.moavi-net .tag.orange,.moavi-net .symbol.orange{background:var(--orangebg)}
.moavi-net .tag.green,.moavi-net .symbol.green{background:var(--greenbg)}.moavi-net .tag.blue,.moavi-net .symbol.blue{background:var(--pale)}.moavi-net .symbol.purple{background:var(--purplebg)}
.moavi-net .sel{display:inline-flex;align-items:stretch;background:var(--page);padding:3px;border-radius:8px;gap:2px}
.moavi-net .sel button{padding:0 12px;height:30px;border-radius:6px;font-size:13px;color:var(--muted);white-space:nowrap}
.moavi-net .sel button:not(.on):hover{background:var(--paper);color:var(--blue)}
.moavi-net .sel.small button{font-size:12px;height:25px;padding:0 10px}
.moavi-net .sel.small button.on{background:var(--paper);color:var(--blue);box-shadow:0 1px 4px #0c254828}
.moavi-net .sep{width:1px;height:18px;background:var(--border);display:inline-block;flex:none}
.moavi-net .summary{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:12px}
.moavi-net .card,.moavi-net .stat{border:1px solid var(--border);background:var(--paper);border-radius:11px;box-shadow:var(--shadow);min-width:0}
.moavi-net .stat{position:relative;display:flex;flex-direction:column;align-items:stretch;text-align:left;justify-content:space-between;min-height:112px;padding:12px 16px;gap:0}
.moavi-net .stat:hover{border-color:var(--block);filter:none!important;box-shadow:0 2px 8px #3b72c31c}
.moavi-net .stat .row{font-size:14px}.moavi-net .stat .row>.ico{color:var(--faint)}
.moavi-net .symbol{width:26px;height:26px;display:grid;place-items:center;border-radius:7px}
.moavi-net .stat strong{font-size:30px;line-height:1.14;letter-spacing:-.03em}
.moavi-net .stat .unit{font-size:13px;margin-left:5px;letter-spacing:0;color:var(--muted);font-weight:600}
.moavi-net .stat small{font-weight:500;color:var(--muted);display:flex;align-items:center;gap:6px}
.moavi-net .stat .meter{width:33%;height:5px;display:flex;gap:2px;background:var(--border);border-radius:3px;overflow:hidden}
.moavi-net .stat .meter i{background:var(--block)}
.moavi-net .stat .dest{display:none;font-size:12px;color:var(--blue);font-weight:700}
@media(min-width:761px){.moavi-net .stat:is(:hover,:focus-visible) .dest{display:block}.moavi-net .stat:is(:hover,:focus-visible) small{display:none}}
.moavi-net .notice{margin-top:10px;background:var(--orangebg);border:1px solid color-mix(in srgb,var(--warn) 50%,var(--paper));border-radius:8px;color:var(--orange);min-height:42px;padding:5px 12px;font-size:13px;gap:9px}
.moavi-net .notice button{color:var(--orange);font-size:13px;white-space:nowrap}
.moavi-net .split{display:grid;gap:var(--gap);grid-template-columns:minmax(0,2.15fr) minmax(392px,1fr);margin-top:var(--gap)}
.moavi-net .card{display:flex;flex-direction:column;overflow:hidden}
.moavi-net .cap{height:var(--head);flex:none;padding:0 18px;border-bottom:1px solid var(--border)}
.moavi-net .cap h2{display:flex;align-items:center;gap:8px;white-space:nowrap}
.moavi-net .cap h2>.ico{color:var(--blue)}.moavi-net .cap h2>.ico.red{color:var(--red)}
.moavi-net .caption{font-size:12px;font-weight:500;color:var(--muted)}
.moavi-net .net-view{display:flex;flex-direction:column;flex:1;min-height:0}
.moavi-net .net-scene{position:relative;min-height:0;flex:1;background:var(--map);overflow:auto}
.moavi-net .net-scene.zone{display:flex;flex-direction:column;background-image:radial-gradient(var(--grid) .93px,transparent 1px);background-size:16px 16px}
.moavi-net .net-canvas{flex:none;position:relative;min-width:690px;height:100%;min-height:350px}
.moavi-net .net-canvas>svg{position:absolute;inset:0;overflow:visible;width:100%;height:100%}
.moavi-net .legend{flex:none;border-top:1px solid var(--border);padding:0 18px;min-height:44px;color:var(--muted);font-size:12px;gap:18px;background:var(--paper)}
.moavi-net .legend span,.moavi-net .inline{display:inline-flex;align-items:center;gap:6px}
.moavi-net .legend span{white-space:nowrap}
.moavi-net .legend .end{gap:7px}.moavi-net .legend .box{border:1.7px dashed var(--warn);border-radius:3px;width:20px;height:13px}
.moavi-net .area{position:absolute;display:flex;flex-direction:column;gap:0;align-items:stretch;justify-content:center;background:var(--paper);border:1.4px solid color-mix(in srgb,var(--accent) 58%,var(--border));border-radius:11px;box-shadow:0 2px 5px #132c5210;cursor:pointer}
.moavi-net .area.observe{border:2px dashed var(--warn)}
.moavi-net .area .top{display:flex;align-items:center;gap:5px;padding:0 8px;flex:1.08;background:color-mix(in srgb,var(--accent) 8%,transparent);border-radius:10px 10px 0 0}
.moavi-net .area .top>.ico{color:var(--accent)}
.moavi-net .area strong{font-size:14px;letter-spacing:0}
.moavi-net .area small{color:var(--muted);font-weight:500}
.moavi-net .area .vms{flex:1;display:flex;align-items:center;justify-content:space-between;gap:4px;padding:0 9px}
.moavi-net .area .chip{display:inline-flex;gap:4px;font-size:12px;padding:3px 6px;align-items:center;background:var(--page);color:var(--text);border-radius:5px;white-space:nowrap}
.moavi-net .area .chip>.ico{color:var(--faint)}
@media(max-width:1280px){.moavi-net .area .top{gap:4px;padding:0 6px}.moavi-net .area .vms{padding:0 5px}.moavi-net .area .chip .ico{display:none}.moavi-net .area strong{font-size:14px}.moavi-net .area small{font-size:11px}.moavi-net .area .top>.ico{width:15px}.moavi-net .area .flag{padding:2px 4px}.moavi-net .area .flag>.ico{display:none}}
.moavi-net .area .flag{display:inline-flex;align-items:center;gap:3px;border-radius:5px;padding:2px 6px;color:#fff;font-size:11px;background:#d32945;white-space:nowrap}
.moavi-net .area .orange{display:flex;gap:3px;align-items:center;font-size:11px}
.moavi-net .area:hover,.moavi-net .area.selected{box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 20%,transparent);border-color:var(--accent);filter:none!important}
.moavi-net .area.outside{border-radius:12px;background:var(--soft);border-color:var(--line);box-shadow:none;flex-direction:row;gap:12px;align-items:center;cursor:default}
.moavi-net .area.outside div{display:flex;flex-direction:column;align-items:start;gap:2px}
.moavi-net .area.outside .ico{color:var(--faint)}
.moavi-net .route,.moavi-net .routeLabel{cursor:pointer}
.moavi-net .route:is(:hover,:focus-visible) .path{filter:drop-shadow(0 0 3px color-mix(in srgb,currentColor 50%,transparent))}
.moavi-net .route:is(:hover,:focus-visible) text{font-weight:700}
.moavi-net .route.fade>path,.moavi-net .route.fade>g{opacity:.33}
.moavi-net .route.fade>rect,.moavi-net .routeLabel.fade rect{stroke:var(--line)}
.moavi-net .route.fade>text,.moavi-net .routeLabel.fade text{fill:var(--muted)}
.moavi-net .area.fade{opacity:1;--accent:var(--faint)!important;border-color:var(--line);box-shadow:none}
.moavi-net .area.fade strong,.moavi-net .area.fade .chip{color:var(--muted)}.moavi-net .area.fade .top{background:var(--soft)}
.moavi-net .route,.moavi-net .area{transition:opacity .14s}
.moavi-net svg text{font-family:inherit;letter-spacing:0;fill:var(--text);font-size:12px}
.moavi-net .run{animation:net-stream 3.4s linear infinite}
@keyframes net-stream{to{stroke-dashoffset:-100}}
.moavi-net .still .run{animation-play-state:paused}
@media(prefers-reduced-motion:reduce){.moavi-net *{animation:none!important;transition:none!important}}
.moavi-net .vtools{background:var(--soft);padding:7px 18px;border-bottom:1px solid var(--border);font-size:12px}
.moavi-net .vtools label{font-weight:600;display:flex;align-items:center;gap:4px}
.moavi-net input[type=checkbox]{accent-color:var(--primary);width:16px;height:16px}
.moavi-net .net-side{min-height:0}
.moavi-net .inner{min-height:0;flex:1;display:flex;flex-direction:column;overflow:auto}
.moavi-net .clock{min-height:36px;gap:5px;color:var(--muted);font-size:12px;margin:0 18px}
.moavi-net .events{flex:1;gap:8px;padding:0 16px 12px}
.moavi-net .event{border:1px solid var(--border);padding:9px 13px;border-radius:8px;display:flex;flex-direction:column;justify-content:space-evenly;position:relative;gap:4px}
.moavi-net .event.current{background:color-mix(in srgb,var(--pale) 64%,var(--paper));border-color:var(--block)}
.moavi-net .event time{font-size:12px;color:var(--muted)}
.moavi-net .event .item{display:flex;justify-content:space-between;font-size:14px;letter-spacing:.005em;line-height:1.4}
.moavi-net .event .item:before{content:"";inset:0;position:absolute;border-radius:8px}
.moavi-net .event .item:focus-visible:before{outline:2px solid var(--block)}
.moavi-net .event .item .ico{color:var(--muted)}.moavi-net .event .link{z-index:1;font-size:12.5px;position:relative}
.moavi-net .event .tag{padding:2px 7px}
.moavi-net .responses{padding:13px 16px 15px;border-top:1px solid var(--border);background:var(--soft);display:grid;gap:10px}
.moavi-net .responses .row{gap:6px}
.moavi-net .responses button{flex:1;padding:0 7px;min-height:33px;font-size:13px}
.moavi-net .responses b{font-size:13px}
.moavi-net .empty{display:flex;flex-direction:column;gap:10px;align-items:center;justify-content:center;flex:1;text-align:center;padding:24px;color:var(--muted)}
.moavi-net .empty strong{font-size:18px}.moavi-net .empty .halo{width:66px;height:66px;display:grid;place-items:center;border-radius:50%;background:var(--greenbg);color:var(--green)}
.moavi-net .sidebody{padding:14px 18px;display:flex;flex-direction:column;gap:12px;flex:1;overflow:auto;min-height:0}
.moavi-net .stats2{display:grid;grid-template-columns:1fr 1fr;border:1px solid var(--border);border-radius:8px;background:var(--soft)}
.moavi-net .stats2 div{padding:10px 14px}.moavi-net .stats2 div+div{border-left:1px solid var(--border)}
.moavi-net .stats2 strong{font-size:25px;display:block;line-height:1.2;margin-top:3px}
.moavi-net .level{display:grid;grid-template-columns:100px 1fr auto;align-items:center;gap:7px;font-size:13px}
.moavi-net .note{background:var(--pale);color:var(--blue);border-radius:7px;font-size:13px;padding:11px 13px;line-height:1.6}
.moavi-net .listline{padding:10px 0;border-bottom:1px solid var(--border);font-size:13px}
.moavi-net .nodelist{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.moavi-net .nodelist span{padding:7px;background:var(--soft);border-radius:5px;font-size:12px;display:flex;justify-content:space-between}


.moavi-net .setupsteps{display:grid;grid-template-rows:repeat(6,minmax(65px,1fr));padding:0 18px;flex:1;overflow:auto}
.moavi-net .stage{gap:14px;position:relative;padding:8px;border-bottom:1px solid var(--border)}
.moavi-net .stage:last-child{border-bottom:0}
.moavi-net .stage .number,.moavi-net .step i{flex:none;width:30px;height:30px;border-radius:50%;background:var(--page);color:var(--muted);display:grid;place-items:center;font-style:normal;font-weight:bold;z-index:1}
.moavi-net .stage:after{content:"";position:absolute;left:22px;top:0;width:2px;height:100%;background:var(--border)}
.moavi-net .stage:first-child:after{top:50%;height:50%}.moavi-net .stage:last-child:after{height:50%}
.moavi-net .now .number,.moavi-net .step.now i{background:var(--primary);color:white}
.moavi-net .done .number,.moavi-net .step.done i{background:var(--greenbg);color:var(--green)}
.moavi-net .stage h3{font-size:15px}.moavi-net .stage p{color:var(--muted);margin-top:4px;font-size:13px}.moavi-net .stage .btn{min-width:128px}
.moavi-net .setupsteps+.legend{justify-content:space-between;background:var(--soft)}
.moavi-net .track{height:6px;border-radius:4px;background:var(--border);overflow:hidden;display:flex}
.moavi-net .track i{display:block;height:100%}
.moavi-net .dialog .cap{padding:0 24px;height:62px}.moavi-net .dialog h2{font-size:18px}.moavi-net .net-modalTitle:focus{outline:none}
.moavi-net .dialog footer{padding:16px 24px;border-top:1px solid var(--border);gap:10px;display:flex;justify-content:flex-end;align-items:center}
.moavi-net .dialog .btn{min-height:36px}
.moavi-net .dialogBody{padding:22px 24px;display:flex;flex-direction:column;gap:18px}
.moavi-net .dialogBody p{font-size:14px;line-height:1.65}
.moavi-net .dialog.wizard{width:min(730px,95vw);max-height:90dvh}
.moavi-net .dialog.wizard{display:flex;flex-direction:column}
.moavi-net .wizard .dialogBody{flex:1 1 auto;gap:15px;overflow:auto;min-height:0}
.moavi-net .wizard .dialogBody>*{flex:none}
.moavi-net .wizard footer{flex:none}
.moavi-net .wizard .protocol{align-items:end}
.moavi-net .wizard .MuiAutocomplete-root{margin-top:6px;min-width:0}
.moavi-net .wizard .MuiAutocomplete-root input.MuiAutocomplete-input{border:0;min-height:0;background:transparent;padding:5px 8px;font-size:14px;outline:none}
.moavi-net .wizard .MuiAutocomplete-root .MuiIconButton-root{min-height:0;padding:3px;border:0;color:var(--muted)}
.moavi-net .wizard .impact{padding:12px 16px}
.moavi-net .impact .listline{padding:7px 0}
.moavi-net .impact .listline:last-child{border-bottom:0}
.moavi-net .warning,.moavi-net .prereq,.moavi-net .responseImpact{display:flex;align-items:center;gap:10px;padding:13px 16px;color:var(--red);background:var(--redbg);border-radius:8px;font-weight:700;line-height:1.6}
.moavi-net .warning{border:1px solid var(--risk)}
.moavi-net .prereq{color:var(--orange);background:var(--orangebg);font-weight:500}
.moavi-net .responseImpact{justify-content:center;font-size:16px}
.moavi-net .normalText{line-height:1.65}
.moavi-net .steps{display:flex;justify-content:space-between;align-items:center;gap:10px}
.moavi-net .steps .step{display:flex;align-items:center;gap:7px;font-size:13px;color:var(--muted);font-weight:700}
.moavi-net .step i{width:26px;height:26px;font-size:12px}
.moavi-net .steps hr{border:none;height:1px;background:var(--border);flex:1}
.moavi-net .steps .now{color:var(--blue)}.moavi-net .steps .done{color:var(--green)}
.moavi-net .wizard h3{font-size:19px}.moavi-net .fields{display:grid;gap:13px}
.moavi-net .field{display:flex;flex-direction:column;gap:6px;font-size:13px;font-weight:700}
.moavi-net .field input:not([type=checkbox]),.moavi-net .field select{width:100%;min-width:0;height:39px;font-weight:500;font-size:14px}
.moavi-net .field .sel button{flex:1}
.moavi-net .choices{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
.moavi-net .choices button{border:1px solid var(--line);border-radius:8px;min-height:48px;gap:9px}
.moavi-net .choices .on{border-color:var(--primary);box-shadow:inset 0 0 0 1px var(--primary);background:var(--pale);color:var(--blue)}
.moavi-net .choices.dual{grid-template-columns:1fr 1fr}
.moavi-net .dual button{flex-direction:column;min-height:108px}
.moavi-net .observe-start{display:grid;gap:8px;margin-top:4px}
.moavi-net .observe-start .dual button{min-height:84px}
.moavi-net .observe-start .goal{display:flex;align-items:center;gap:8px;font-size:13px;flex-wrap:wrap}
.moavi-net .observe-start .goal input{border:1px solid var(--line);border-radius:6px;padding:5px 8px;font:inherit;background:transparent;color:inherit}
.moavi-net .observe-start .goal input[aria-invalid=true]{border-color:#e53935}
.moavi-net .summaryline{background:var(--soft);padding:13px 16px;border-radius:8px;font-size:13px}
.moavi-net .summaryline .between+.between{margin-top:8px}
.moavi-net .impact{padding:16px;border:1px solid var(--border);border-radius:8px}
.moavi-net .impact b{font-size:27px;line-height:1;color:var(--blue)}
.moavi-net .check{display:flex;gap:8px;align-items:center;cursor:pointer}
.moavi-net .wide{width:min(1180px,96vw)}
/* 세 보기는 상태 선과 강조 방식을 공유한다. */
.moavi-net .direction{vertical-align:-.2em!important}
.moavi-net .urgent,.moavi-net .btn.urgent:hover{background:#c92540;color:white;border-color:#c92540}
.moavi-net .remark{font-size:11.5px}
.moavi-net .net-setupRow{flex-direction:row;padding:0 17px;min-height:46px;margin-top:12px;font-size:13px;gap:14px}
.moavi-net .net-setupRow .track{width:clamp(94px,14vw,226px)}
.moavi-net .net-setupRow .track i{background:var(--primary)}
.moavi-net .net-setupRow+.net-primary{margin-top:10px}
.moavi-net .legend{gap:15px}
.moavi-net .legend .link{font-size:12px}
.moavi-net .route.spot .path{opacity:1;filter:drop-shadow(0 0 3px color-mix(in srgb,var(--block) 35%,transparent))}
.moavi-net .zone .route.spot .path{stroke-width:4.5px}
.moavi-net .subdued.vmNode{opacity:.84}
.moavi-net .vmNode.spot rect:first-child{stroke:var(--risk);stroke-width:2px;fill:var(--redbg)}
.moavi-net .vmNode.spot text{fill:var(--red)!important;font-weight:700}
.moavi-net .area.subdued{border-color:var(--line);box-shadow:none}
.moavi-net .area.subdued.observe{border-color:color-mix(in srgb,var(--warn) 68%,var(--paper))}
.moavi-net .area.subdued .top{background:var(--soft)}
.moavi-net .net-scene.zone .route.fade>text{font-weight:500!important}
.moavi-net .net-scene.zone .route.fade>rect{fill:var(--soft)}
.moavi-net .area.subdued strong,.moavi-net .chip.subdued{color:var(--muted)}
.moavi-net .area.subdued .flag{background:var(--redbg);color:var(--red)}
.moavi-net .area.spot{border-color:var(--risk);box-shadow:0 0 0 3px color-mix(in srgb,var(--risk) 13%,transparent)}
.moavi-net .area.outside.spot,.moavi-net .area .chip.spot{background:var(--redbg);color:var(--red);font-weight:700}
.moavi-net .area .chip.spot svg,.moavi-net .outside.spot svg,.moavi-net .outside.spot small{color:inherit}
.moavi-net .events{gap:6px;padding-bottom:8px;}
.moavi-net .event{padding:6px 12px;gap:1px}
.moavi-net .event .tag{padding:1px 6px}
.moavi-net .reason{font-size:12px;color:var(--muted)}
.moavi-net .clock{min-height:34px}
.moavi-net .clock .inline{gap:4px}
.moavi-net .responses{padding:10px 15px 12px;gap:8px}
.moavi-net .responses button{flex:auto;min-height:33px;padding:0 7px;font-size:12px}
.moavi-net .responses button:first-child{flex-grow:1.3}
.moavi-net .reachBody{gap:10px;justify-content:space-evenly}
.moavi-net .reachBody strong{font-size:21px}
.moavi-net .reachBody strong small{font-size:14px;color:var(--red)}
.moavi-net .zoneVM{gap:5px}
.moavi-net .zoneVM span{gap:4px;padding:5px 6px}
.moavi-net .zoneVM b.orange{font-weight:500}
.moavi-net .collector{gap:9px;padding:16px;font-size:13px}
.moavi-net .collector p{max-width:300px;line-height:1.65}
.moavi-net .collector .idle{background:var(--pale);color:var(--blue)}
.moavi-net .health{margin:0 18px 16px;padding:13px 16px;background:var(--soft);border:1px solid var(--border);border-radius:9px;display:grid;gap:10px;font-size:13px}
.moavi-net .health .between:nth-child(3){border-top:1px solid var(--border);padding-top:10px}
.moavi-net .miniHistory{display:grid;grid-template-columns:repeat(7,1fr);gap:6px;align-items:end;font-size:11px;color:var(--muted);min-height:74px}
.moavi-net .miniHistory div{display:grid;text-align:center;gap:4px}
.moavi-net .miniHistory i{background:var(--block);width:60%;margin:auto;border-radius:3px}
@media(min-width:1680px){
 .moavi-net{--head:60px;--hero:clamp(540px,calc(100vh - 414px),700px);--gap:20px}.moavi-net .headline{height:74px}.moavi-net nav{height:48px}
 .moavi-net .stat{min-height:125px;padding:14px 20px}.moavi-net .stat strong{font-size:34px}.moavi-net .stat small,.moavi-net .caption,.moavi-net .legend,.moavi-net .clock,.moavi-net .event time,.moavi-net .event .link{font-size:13px}
 .moavi-net .notice{min-height:44px;margin-top:12px}.moavi-net .event{padding:12px 17px}.moavi-net .event .item{font-size:16px}
 .moavi-net .events{gap:12px;padding:0 20px 16px}.moavi-net .responses{padding:16px 20px 18px}.moavi-net .clock{min-height:42px;margin:0 20px}
 .moavi-net .area .top{padding:0 15px;gap:10px}.moavi-net .area strong{font-size:17px}.moavi-net .area .chip{font-size:14px;padding:4px 9px}.moavi-net .area .vms{padding:0 13px}
 .moavi-net .area small,.moavi-net .area .flag,.moavi-net .area .orange{font-size:13px}.moavi-net .cap{padding:0 20px}.moavi-net h2{font-size:17px}
 .moavi-net .legend{min-height:50px;gap:25px}
 .moavi-net .net-setupRow{min-height:54px}
 .moavi-net .event .reason{font-size:14px}.moavi-net .responses button{font-size:14px}
 .moavi-net .reachBody{gap:18px}.moavi-net .reachBody .level,.moavi-net .reachBody .note,.moavi-net .health,.moavi-net .collector{font-size:15px}
}.moavi-net{font-size:14px;line-height:1.45;min-width:0}
.moavi-net h2,.moavi-net h3,.moavi-net strong,.moavi-net b{font-weight:700;color:inherit}
.moavi-net button.link{color:var(--blue)}
.moavi-net .clip{white-space:nowrap;min-width:0;overflow:hidden;text-overflow:ellipsis}
.moavi-net .cap>.row{min-width:0;overflow:hidden}
.moavi-net .controls,.moavi-net .btn,.moavi-net .area small,.moavi-net .area .flag,.moavi-net .area .orange{flex-shrink:0}
.moavi-net .area .chip{max-width:44%}
.moavi-net .area .chip span{overflow:hidden;text-overflow:ellipsis}
.moavi-net .area .chip:hover{color:var(--blue)}
.moavi-net .area .top,.moavi-net .area .vms{width:100%;min-width:0}
.moavi-net .net-primary{grid-template-rows:clamp(435px,var(--available,55vh),705px)}
.moavi-net .area .top{justify-content:flex-start}
.moavi-net .area .top .end{flex:1}
.moavi-net .area .top strong{flex:0 1 auto}
.moavi-net .area .top small,.moavi-net .area .top .flag{white-space:nowrap}
.moavi-net .area .top .flag{padding-inline:4px}
.moavi-net .area .vms button{font-size:12px}
.moavi-net .event{min-width:0;min-height:101px}
.moavi-net .events{display:flex;flex-direction:column;flex:1}
.moavi-net .events .event{flex:1;max-height:160px}
.moavi-net .events .event.open{flex:none;max-height:none}
.moavi-net .event .summary{position:relative;z-index:1;display:flex;flex-direction:column;gap:5px;margin-top:6px;padding-top:9px;border-top:1px solid var(--border);font-size:13px;line-height:1.45}
.moavi-net .event .summary h4{font-size:12px;font-weight:700;color:var(--muted);margin-top:2px}
.moavi-net .event .summary .flow{display:flex;justify-content:space-between;gap:10px}.moavi-net .event .summary .flow>span{min-width:0;overflow-wrap:anywhere}
.moavi-net .event .summary .muted{color:var(--muted)}
.moavi-net .event .summary ul{margin:0;padding-left:18px}
.moavi-net .event .summary .ack{align-self:flex-start;margin-top:4px;min-height:34px;padding:0 14px;font-size:13.5px;color:var(--green);border-color:var(--green)}
.moavi-net .event .summary .ack:hover{background:var(--greenbg)}
.moavi-net .responses .row{flex-wrap:wrap}
.moavi-net .responses .btn{white-space:normal}
.moavi-net .legend{flex-wrap:wrap;gap:6px 12px;padding:7px 16px}
.moavi-net .dialog{background:var(--paper);display:flex;flex-direction:column;width:min(620px,92vw);max-height:90dvh;overflow:auto}
.moavi-net .dialogBody{overflow:auto}
.moavi-net footer{flex-wrap:wrap}
.moavi-net .reachBody{justify-content:flex-start}
.moavi-net .nodelist span{flex-wrap:wrap;min-width:0}
.moavi-net .stat{height:auto;min-height:112px}
.moavi-net .stat strong{overflow-wrap:anywhere}
.moavi-net .stat small{word-break:keep-all;text-wrap:balance}
@media(min-width:1101px) and (max-width:1500px){.moavi-net .stat{padding-inline:11px}.moavi-net .stat small{font-size:11.5px}}
.moavi-net .stat:first-child{container-type:inline-size}
.moavi-net .stat:first-child strong{font-size:min(30px,16cqi);font-variant-numeric:tabular-nums}
.moavi-net .stat:first-child small{display:block;word-break:keep-all;line-height:1.25}
@media(min-width:1101px){.moavi-net .summary{grid-template-columns:minmax(0,1.3fr) repeat(5,minmax(0,1fr))}}
.moavi-net .net-setupRow{display:flex;align-items:center;flex-wrap:wrap}
.moavi-net .vmNode{cursor:pointer}
.moavi-net .net-scene{isolation:isolate}
.moavi-net .net-flow{container-type:inline-size}
@container (max-width:850px){
 .moavi-net .net-flow .caption,.moavi-net .area .chip .ico{display:none}
 .moavi-net .area .top,.moavi-net .area .vms{padding-inline:5px;gap:3px}
 .moavi-net .area .top strong{font-size:12px}
 .moavi-net .area .flag .ico{display:none}
 .moavi-net .area .chip{font-size:11px;padding:3px}
}
.moavi-net .legend button{white-space:nowrap}
.moavi-net .stat .dest{white-space:normal}
.moavi-net .setupsteps .stage .btn{white-space:normal}
.moavi-net .events .event .item{text-align:left}
@media(min-width:1680px){.moavi-net .stat{min-height:125px}}
@media(max-width:1400px){
 .moavi-net .split{grid-template-columns:minmax(0,2.15fr) minmax(368px,1fr)}
 .moavi-net .cap{padding:0 12px}
 .moavi-net .caption{display:none}
 .moavi-net .stat{padding:10px}
 .moavi-net .stat .row{gap:4px;font-size:13px}
 .moavi-net .legend{gap:4px 9px;padding:6px 9px}
 .moavi-net .sel button{padding:0 8px}
}
@media(max-width:1100px){
 .moavi-net .net-primary,.moavi-net .net-setupRow+.net-primary{grid-template-columns:minmax(0,1fr);grid-template-rows:530px minmax(450px,auto)}
 .moavi-net .summary{grid-template-columns:repeat(3,minmax(0,1fr))}
 .moavi-net .events{max-height:460px;overflow:auto}
}
@media(max-width:680px){
 .moavi-net .summary{grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
 .moavi-net .cap,.moavi-net .row,.moavi-net .between,.moavi-net .stage,.moavi-net .vtools{flex-wrap:wrap;height:auto;padding-block:6px}
 .moavi-net .cap h2{white-space:normal}
 .moavi-net .dialog .cap{height:auto;min-height:48px}
 .moavi-net .stat small,.moavi-net .stat .row{flex-wrap:wrap}
 .moavi-net .controls{gap:2px;max-width:100%}
 .moavi-net .sel button{padding:0 6px;font-size:12px}
 .moavi-net .sel button .ico,.moavi-net .steps .step:not(.now) span,.moavi-net .stage:after{display:none}
 .moavi-net .stage .grow{flex-basis:75%}
 .moavi-net .stage .btn{margin-left:auto}
 .moavi-net .stage{gap:4px}
 .moavi-net .steps{gap:3px}
 .moavi-net .dialogBody,.moavi-net .dialog footer{padding:12px}
 .moavi-net .event{min-height:145px}
 .moavi-net .responses .btn{flex-basis:40%}
 .moavi-net .nodelist{grid-template-columns:1fr}
}


.moavi-net .net-scene.zone{overflow:hidden}
.moavi-net .zone .net-canvas{min-width:0;min-height:0;width:100%;height:100%}
.moavi-net .zone .net-canvas>svg{overflow:hidden}
.moavi-net .zone .area{overflow:hidden;z-index:1}
.moavi-net .area.outside{cursor:pointer;flex-direction:column;gap:0}
.moavi-net .area .outside-open .clip{display:flex;flex-direction:column;align-items:center;line-height:1.25}
.moavi-net .area .outside-open{gap:6px;max-width:100%;min-width:0;justify-content:center}
.moavi-net .zone .area .inside-count{position:absolute;right:5px;bottom:4px;min-height:19px;background:var(--pale);color:var(--blue);border-radius:5px;font-size:11.5px;font-weight:700;padding:2px 5px;white-space:nowrap}
.moavi-net .zone .area .inside-count.risk{background:var(--redbg);color:var(--red)}
.moavi-net .zone .area .inside-count:hover{text-decoration:underline}
.moavi-net .zone .area.has-inside .vms{padding-right:65px}
.moavi-net .zone .dense .area.has-inside .top{align-content:flex-start;padding:2px 4px 0;gap:2px}
.moavi-net .zone .dense .area.has-inside .end{display:none}
.moavi-net .zone .dense .area.has-inside .inside-count{bottom:1px;right:3px;padding:1px 3px;line-height:16px}
.moavi-net .zone .dense .area.has-inside .orange{display:none}
.moavi-net .zone .area.outside:has(.inside-count) .outside-open{padding-right:55px}
.moavi-net .zone .dense .area.outside .outside-open>.ico{display:none}
.moavi-net .zone .routeLabel text{font-size:11.5px;font-weight:600}
.moavi-net .net-flow .flow-legend .zone-totals{display:inline}
.moavi-net .net-flow .flow-legend small{white-space:normal}
.moavi-net .area.outside small{display:flex;align-items:center;justify-content:center;color:var(--blue);font-weight:600}
.moavi-net .zone .dense .outside .clip{line-height:1.1}
.moavi-net .zone .dense .outside small{font-size:11px}
.moavi-net .area.focus-path{border-color:var(--blue);box-shadow:0 0 0 2px var(--pale)}
.moavi-net .vmNode.focus-path rect:first-child{stroke:var(--blue);stroke-width:2px}
.moavi-net .zone .area .top,.moavi-net .zone .area .vms{gap:4px;padding-inline:7px}
.moavi-net .zone .area .chip{min-width:0;max-width:none;padding:2px 4px}
.moavi-net .zone .area .moreVM{flex:none;white-space:nowrap;color:var(--muted)}
.moavi-net .zone .narrow .top>.ico,.moavi-net .zone .narrow .flag>.ico,.moavi-net .zone .narrow .orange>.ico{display:none}
.moavi-net .zone .narrow .area strong{font-size:13px}
.moavi-net .zone .narrow .area :is(small,.flag,.orange,.moreVM){font-size:11px}
.moavi-net .zone .narrow .area .chip{font-size:12px}.moavi-net .zone .narrow .chip>.ico{display:none}
.moavi-net .zone .narrow .area.outside{gap:4px}
.moavi-net .zone .narrow .outside>.ico{width:18px}
.moavi-net .zone .dense .area .vms,.moavi-net .zone .dense .outside>.ico{display:none}
.moavi-net .zone .dense .top{border-radius:8px;padding-inline:6px;gap:1px 4px;flex-wrap:wrap;align-content:center;line-height:1.3}
.moavi-net .zone .dense .area strong{width:100%;text-align:left;font-size:13px}
.moavi-net .zone .dense .area .flag{padding:1px 3px}
.moavi-net .net-side{container-type:size}
@container (max-height:490px){
 .moavi-net .net-side .clock{min-height:26px;font-size:11px}
 .moavi-net .net-side .event{min-height:80px;line-height:1.15;padding:4px 9px}
 .moavi-net .net-side .event .item{font-size:13px;line-height:1.2}
 .moavi-net .net-side .event .link,.moavi-net .net-side .event time{font-size:11px}
 .moavi-net .net-side .responses{padding:6px 12px 8px;gap:4px}
 .moavi-net .net-side .responses .btn{min-height:29px}
}
@media(max-height:800px) and (min-width:1101px){
 .moavi-net{--head:48px;--gap:10px}
 .moavi-net .net-primary{grid-template-rows:clamp(310px,var(--available,55vh),705px)}
 .moavi-net .net-setupRow{min-height:36px;margin-top:6px}
 .moavi-net .stat{min-height:100px;padding-block:8px}
 .moavi-net .notice{min-height:36px;margin-top:7px}
 .moavi-net .legend{min-height:38px;padding-block:4px}
 .moavi-net .setupsteps{grid-template-rows:repeat(6,minmax(min-content,1fr))}
 .moavi-net .stage{padding-block:5px}
 .moavi-net .stage p{margin-top:2px}
}
.moavi-net .net-flow>.cap{position:relative;z-index:3;gap:8px;padding-inline:14px}
.moavi-net .net-flow>.cap>.row{flex:1;overflow:visible;gap:14px}
.moavi-net .net-flow .controls{gap:4px}
.moavi-net .flow-search{display:flex;align-items:center;flex:1;min-width:0;max-width:300px;position:relative}
.moavi-net .flow-search input:not([type=checkbox]){padding-inline:32px;width:100%;min-width:0;background:var(--map);border-color:color-mix(in srgb,var(--block) 48%,var(--border));color:var(--text)}
.moavi-net .flow-search>svg{position:absolute;left:10px;color:var(--blue);pointer-events:none}
.moavi-net .flow-search>button{position:absolute;right:1px}
.moavi-net .flow-search input::placeholder{color:var(--muted);opacity:1}
.moavi-net .results{position:absolute;top:calc(100% + 4px);width:max(100%,235px);background:var(--paper);border:1px solid var(--line);box-shadow:0 8px 18px #05173320;border-radius:8px;overflow:auto;max-height:215px}
.moavi-net .results button{width:100%;justify-content:space-between;padding:10px;font-size:13px}
.moavi-net .results small{color:var(--muted);white-space:nowrap}
.moavi-net .results button:is(:hover,[aria-selected=true]){background:var(--pale);color:var(--blue)}
.moavi-net .search-status{padding:5px 16px;font-size:12px;background:var(--pale);color:var(--blue);flex:none}
.moavi-net .net-flow.wide{position:fixed;inset:4vh 4vw;z-index:1250;box-shadow:0 0 0 100vw #0815318f}
.moavi-net .vtools{padding:4px 14px;gap:6px;flex:none}
.moavi-net .vtools>.row{gap:8px}
.moavi-net .vtools .tag{min-height:26px;padding:4px 10px;box-shadow:inset 0 0 0 1px var(--line)}
.moavi-net .vtools .tag:is(.red,.solid){box-shadow:none}
.moavi-net .vtools .tag.solid{background:#bd2841;color:white}
.moavi-net .traffic-summary{display:grid;grid-template-columns:minmax(0,1.45fr) minmax(0,1fr) auto;align-items:center;gap:22px;padding:9px 16px;font-size:13px;flex:none}
.moavi-net .traffic-summary>button{display:grid;grid-template-columns:minmax(0,1fr);text-align:left;gap:1px}
.moavi-net .traffic-summary>button:hover strong{color:var(--blue)}
.moavi-net .traffic-summary .between{gap:4px}.moavi-net .traffic-summary small{font-size:11.5px;color:var(--muted);font-weight:500;white-space:nowrap}
.moavi-net .traffic-summary b{font-size:12px;white-space:nowrap}
.moavi-net .traffic-mix{display:flex;gap:0;margin:6px 0;height:7px;border-radius:5px;overflow:hidden}
.moavi-net .traffic-chart{flex:1;min-height:0;position:relative;background:var(--map);border-top:1px solid var(--border);overflow:hidden}
.moavi-net .traffic-chart>svg{position:absolute;inset:0}
.moavi-net .traffic-chart :is(.bar,.band){cursor:pointer}
.moavi-net .traffic-chart .bar-name{position:absolute;transform:translateY(-50%);flex-direction:column;align-items:flex-start;font-size:12.5px;gap:1px;line-height:1.2}
.moavi-net .bar-name.matched strong{text-decoration:underline;text-underline-offset:2px}
.moavi-net .traffic-chart .bar-name.src{transform:translate(-100%,-50%);align-items:flex-end}
.moavi-net .traffic-chart .bar-name.service{padding:3px 6px;font-size:12px;background:var(--paper);border:1px solid var(--line);box-shadow:var(--shadow);border-radius:6px;align-items:center}
.moavi-net .traffic-chart .bar-name .clip{max-width:100%}
.moavi-net .traffic-chart .bar-name small{font-weight:500;color:var(--muted);font-size:11.5px}
.moavi-net .net-flow .legend .caption{margin-left:auto}
.moavi-net .net-flow>.legend{border-top:0;border-bottom:1px solid var(--border)}
.moavi-net .net-flow .flow-legend{gap:4px 6px;padding-inline:12px}
.moavi-net .vm-pages button{font-size:12px;min-height:24px}
.moavi-net .vm-pages button:disabled{color:var(--muted)}
.moavi-net .flow-legend .legend-toggle{min-height:26px;padding:0 5px;gap:4px;border-radius:5px;color:var(--text);background:var(--soft);box-shadow:inset 0 0 0 1px var(--border)}
.moavi-net .flow-legend .legend-toggle[aria-pressed=false]{color:var(--faint);background:none;text-decoration:line-through}
.moavi-net .legend-toggle[aria-pressed=false] :is(i,svg){opacity:.4}
.moavi-net .flow-legend .legend-toggle:is(:hover,:focus-visible){background:var(--pale);box-shadow:inset 0 0 0 1px var(--block)}
.moavi-net .flow-legend small{margin-inline:4px;white-space:nowrap}
.moavi-net .flow-legend .link{min-height:26px}
.moavi-net .net-flow .hidden-flows{height:100%;flex-direction:row;gap:6px;flex-wrap:wrap;align-content:center}
.moavi-net .hidden-flows .link{font-size:inherit;min-height:28px}
@container (max-width:900px){
 .moavi-net .net-flow .legend.flow-legend{gap:4px;padding-inline:8px}
 .moavi-net .flow-legend .legend-toggle{padding-inline:3px;gap:3px}
 .moavi-net .legend-toggle svg:not(.ico){width:20px}
}
.moavi-net.traffic-detail{font-size:14px}
.moavi-net.traffic-detail table{border-collapse:collapse;text-align:left;width:100%;margin-top:18px}
.moavi-net.traffic-detail h3{margin-top:10px;color:var(--blue)}
.moavi-net.traffic-detail :is(th,td){padding:8px;border-bottom:1px solid var(--border);font-size:13px}
.moavi-net.traffic-detail th{color:var(--muted);background:var(--soft)}
@container (max-width:980px){.moavi-net .net-flow .legend .caption{display:none}}
@container (max-width:820px){
 .moavi-net .net-flow .controls .sel button{padding-inline:8px}
 .moavi-net .net-flow .cap>.row{gap:8px}
 .moavi-net .net-flow .legend{gap:5px 8px;padding-inline:10px}
 .moavi-net .traffic-summary{gap:12px;padding:7px 12px}
}
@container (max-width:690px){
 .moavi-net .net-flow>.cap{flex-wrap:wrap;height:auto;padding:6px 10px}
 .moavi-net .net-flow>.cap>.row{flex-basis:100%}
 .moavi-net .net-flow .controls{width:100%;justify-content:space-between}
 .moavi-net .traffic-summary{grid-template-columns:1fr auto;gap:4px}
 .moavi-net .traffic-summary>div{grid-column:1/-1;grid-row:2}
 .moavi-net .traffic-summary>button .between{flex-wrap:wrap;gap:0}
}
`
