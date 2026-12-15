
import re,json,html,hashlib,pathlib
P=pathlib.Path('.')
raw=(P/'Fixed-SEE-Positions.json').read_bytes()
d=json.loads(raw); p=d['positions']; assert len(p)==len({a['id'] for a in p})==12
esc=html.escape
names=dict(zip([r['id'] for r in p],['無防備な歩の捕獲','取り返しあり・先手','取り返しあり・後手','平手からの交換','先手1手詰め','後手1手詰め','3手詰め','詰み手数の比較','王手回避','唯一の王手回避・先手','唯一の王手回避・後手','非ルートの複数捕獲']))
rules=['飛車で守られていない歩を取ることを確認する。','金に取り返される飛車取りを避ける。','同種の取り返しを後手側で確認する。','棋譜の合法再生・持駒・履歴の対照。最善手の正解ラベルなし。','先手の1手詰め。','後手の1手詰め。','到達深さ3で3手詰め。','長い詰みより1手詰めを優先。','選択手で王手が解消する。','唯一の回避を選ぶ。','後手側で唯一の回避を選ぶ。','合法PVを確認する。最善手の正解ラベルなし。']
rooms=[('pos','固定12局面'),('exchange','交換評価（SEE）'),('search','探索木と手順序'),('metrics','計測・評価指標'),('formal','正式比較・原票'),('ledger','実験履歴・研究台帳')]
nav=''.join(f'<a href="#{a}">{i+1}. {b}</a> ' for i,(a,b) in enumerate(rooms))
fixed='<p>GitHubから取得した固定 <a href="https://github.com/tetsujisugimori-coder/Shogi-App/blob/4ff37873d085bc93c987a9e5d842d9cac0c6b872/docs/benchmarks/see-comparison-phase2/Fixed-SEE-Positions.json">SFEN表示用目録</a>。SFENには棋譜履歴や完全な状態は含まれません。SHA-256は原目録に記載された全状態指紋であり、SFENのハッシュではありません。</p>'
common='''<section id="search"><h2>3. 探索木と手順序</h2><p><strong>合成のαβ教材。</strong> 左右の探索順を入れ替えます。同じ木の評価・勝敗は変えず、訪問する枝が変わります。固定将棋局面の合法手やPVではありません。</p>SEARCH</section>
<section id="metrics"><h2>4. 計測・評価指標</h2><p>固定深さ3と時間100ms（要求深さ4）は別集計です。12局面×5反復×2群×2条件＝240試行予定（120組）。</p><ul><li>固定深さ：双方が同じ深さに到達した組でノードを比較。</li><li>時間予算：到達深さと期限切れを別に集計。深さが違う組の評価差は集計しない。</li><li>悪手率・最善手一致率：事前ラベルの適用範囲だけ。正解なし・未計測を失敗にも成功にも数えない。</li><li>実行時間・指し手品質・副作用は別評価。合成教材の数値は実測に混ぜない。</li></ul></section>
<section id="formal"><h2>5. 正式比較・原票</h2><p><strong>0/240・HOLD。SEE採用は判定不能。</strong> このHTMLは計測を起動しません。開始には固定版、計測条件、独立開始審査、原票の保全経路が必要です。レビューURLやローカルPASSだけでは許可になりません。</p><p>状態の区別：未実行・完全な試行・期限切れ・プロセス失敗・契約不整合・重複。現段階では空欄を0ミリ秒・0ノードと扱いません。</p></section>'''
controls='''<label>合成木のみに適用する探索順 <select id="order"><option value="A">A→B</option><option value="B">B→A</option></select></label><output id="path" aria-live="polite"></output><ol id="visits"></ol>'''
js='''<script>
const t=document.getElementById('order'),vis=document.getElementById('visits');
function trace(){const order=t.value==='A'?['A','B']:['B','A'];const branches={A:[3,5],B:[2,9]};let alpha=-Infinity,n=0;const logs=[];
for(const arm of order){let beta=Infinity;for(let i=0;i<branches[arm].length;i++){const x=branches[arm][i];beta=Math.min(beta,x);n++;logs.push(arm+(i+1)+' を読む → '+x);if(beta<=alpha && i+1<branches[arm].length){logs.push(arm+(i+2)+' を枝刈り');break;}}alpha=Math.max(alpha,beta);}
vis.replaceChildren(...logs.map(x=>{const e=document.createElement('li');e.textContent=x;return e}));document.getElementById('path').textContent='合成木の根評価 '+alpha+' ／ 葉を訪問 '+n+'/4';}
t.onchange=trace;trace();
</script>'''
legacy=(P/'base.html').read_text()
op=legacy.replace('SHOGI AI RESEARCH · AC','SHOGI AI RESEARCH · 第2期第3便').replace('固定局面・合成教材・正式計測を別に見る。','12の固定局面と、手順序で変わる探索を比べる。正式比較は0/240。')
op=re.sub(r'<nav>.*?</nav>','<nav>'+nav+'</nav>',op,count=1)
op=op.replace('<h2>局面研究</h2>','<h2>1. 固定12局面</h2>'+fixed).replace('<h2>交換木（合成）</h2>','<h2>2. 交換評価（SEE）</h2>').replace('<h2>研究・証拠・判定台帳</h2>','<h2>6. 実験履歴・研究台帳</h2><p>#224の旧P2はUNKNOWN、#225は研究専用Draft。旧障害の解消や製品採用はこの展示から判断しません。</p>')
op=op.replace('<section id="ledger">',common.replace('SEARCH',controls)+'<section id="ledger">').replace('</script></html>','</script>'+js+'</html>')
op=op.replace("new Option(x.id)","new Option((labels[x.id]||x.id)+' · '+x.id)").replace('let rows=[];', 'const labels='+json.dumps(names,ensure_ascii=False)+';let rows=[];')
op=op.replace("'参照局面 '+rows[q('fixed').selectedIndex].id","'参照局面 '+rows[q('fixed').selectedIndex].id+' ／ '+ (rows[q('fixed').selectedIndex].expectation||'')").replace('padding:1rem;margin','padding:clamp(.6rem,2.3vw,1rem);margin')
(P/'Shogi-AI-Lab-V3.html').write_text(op)
kanji=dict(zip('plnsgbrk','歩香桂銀金角飛玉'));kanji.update(dict(zip(['+p','+l','+n','+s','+b','+r'],'と杏圭全馬龍')))
def board(sf):
 field,turn,hand,move=sf.split()
 rows=[]
 for rank,row in enumerate(field.split('/'),1):
  cells=[]
  for x in re.findall(r'\+[PLNSGBRplnsgbr]|[1-9PLNSGBRKplnsgbrk]',row):
   if x.isdigit(): cells.extend(['<td aria-label="空"></td>']*int(x))
   else:
    low=x.lower(); owner='b' if x==x.upper() else 'w'; ja=kanji[low]
    cells.append(f'<td data-owner="{owner}" aria-label="{"先手" if owner=="b" else "後手"}{ja}"><span>{ja}</span></td>')
  assert len(cells)==9
  rows.append('<tr><th scope="row">'+str(rank)+'</th>'+''.join(cells)+'</tr>')
 assert len(rows)==9
 return '<table aria-label="将棋盤、上は後手側"><thead><tr><td></td>'+''.join(f'<th scope="col">{i}</th>' for i in range(9,0,-1))+'</tr></thead><tbody>'+''.join(rows)+'</tbody></table>'
cards=''.join(f'<details><summary>{esc(names[a["id"]])} · {esc(a["id"])}</summary><p>{rules[i]}</p>{board(a["sfen"])}<p><code>{esc(a["sfen"])}</code></p><p>全状態 SHA-256 <code>{esc(a["fixtureStateSha256"])}</code></p></details>' for i,a in enumerate(p))
css=legacy.split('<style>',1)[1].split('</style>',1)[0].replace('#board','table')+' details{margin:.4rem 0}summary{padding:.4rem} code{overflow-wrap:anywhere}nav a{display:inline-block;margin-right:.7rem}table th{font-size:.8rem}'
st=f'''<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>将棋AI研究室 第3便・静的版</title><style>{css}</style><header><div><p>第2期第3便 · JavaScript不要</p><h1>将棋AI研究室</h1><p>第3便・正式比較0/240</p><nav>{nav}</nav></div></header><main><section id="pos"><h2>1. 固定12局面</h2>{fixed}{cards}</section><section id="exchange"><h2>2. 交換評価（SEE）</h2><p>合成教材：歩+100、取り返し−500なら累計−400。駒価値は教材だけの仮定です。実局面や正式値ではありません。</p></section>{common.replace('SEARCH','<p>A→Bは根評価3、葉3/4。B→Aも根評価3、葉4/4。</p>')}<section id="ledger"><h2>6. 実験履歴・研究台帳</h2><p>#224の旧P2はUNKNOWN、#225は研究専用Draft。正式CI・長期保全・採用は別判定。</p></section></main></html>'''
(P/'Shogi-AI-Lab-V3-Static.html').write_text(st)

