package com.huangwo.museandroid;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.graphics.drawable.*;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import androidx.core.content.FileProvider;
import androidx.webkit.*;
import org.json.*;
import java.io.*;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.text.SimpleDateFormat;
import java.util.*;
import java.util.concurrent.Executors;
import javax.crypto.*;
import javax.crypto.spec.*;

public class MainActivity extends Activity {
    static final String VERSION = "1.1.1";
    static final String MUSE_URL = "https://muse.ai";
    static final String WAITLIST_URL = "https://zonghengmuse.xyz";
    static final String REPO_URL = "https://github.com/huangwo/muse-app";
    static final String DOUYIN_URL = "https://v.douyin.com/tXwtZT6Wh4o/";
    static final int BG = Color.BLACK, CARD = Color.parseColor("#1C1C1E"),
            CARD2 = Color.parseColor("#2C2C2E"), BLUE = Color.parseColor("#0A84FF"),
            GRAY = Color.parseColor("#98989F"), RED = Color.parseColor("#FF453A"),
            GREEN = Color.parseColor("#30D158"), SEP = Color.parseColor("#38383A");
    final List<JSONObject> accounts = new ArrayList<>();
    final List<WebView> preloads = new ArrayList<>();
    FrameLayout root; LinearLayout page; WebView web; FrameLayout webWrap;
    LinearLayout tabBar; int curTab = 0;
    ValueCallback<Uri[]> fileCb; Uri cameraUri; String currentId;

    int dp(int v){ return (int)(v*getResources().getDisplayMetrics().density); }
    SharedPreferences sp(){ return getSharedPreferences("muse", MODE_PRIVATE); }
    GradientDrawable round(int color,int r){ GradientDrawable d=new GradientDrawable(); d.setColor(color); d.setCornerRadius(dp(r)); return d; }
    GradientDrawable roundStroke(int color,int r,int stroke,int sc){
        GradientDrawable d=round(color,r); d.setStroke(dp(stroke),sc); return d;
    }
    TextView tv(String s,int size,int color,boolean bold){
        TextView t=new TextView(this); t.setText(s); t.setTextSize(size); t.setTextColor(color);
        if(bold) t.setTypeface(Typeface.DEFAULT_BOLD); return t;
    }
    LinearLayout.LayoutParams lp(int w,int h,int top){
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(w,h); p.topMargin=dp(top); return p;
    }
    void toast(String s){ Toast.makeText(this,s,Toast.LENGTH_SHORT).show(); }

    // 圆形 Logo：预制透明圆形高清图（logo_circle，超采样抗锯齿），无白边/无描边/无阴影层，避免毛边
    static class CircleLogo extends View {
        final Bitmap bmp;
        final Paint p=new Paint(Paint.ANTI_ALIAS_FLAG|Paint.FILTER_BITMAP_FLAG|Paint.DITHER_FLAG);
        CircleLogo(Context c,int res){ super(c);
            BitmapFactory.Options o=new BitmapFactory.Options(); o.inScaled=false;
            bmp=BitmapFactory.decodeResource(c.getResources(),res,o);
            setBackground(null);
            setOutlineProvider(new ViewOutlineProvider(){
                public void getOutline(View v,Outline out){ out.setOval(0,0,v.getWidth(),v.getHeight()); }
            });
            setElevation(2*getResources().getDisplayMetrics().density);
        }
        @Override protected void onDraw(Canvas cv){
            // 内缩 0.5px 让圆形边缘完整落在视图内，不被边界切出锯齿
            cv.drawBitmap(bmp,null,new RectF(0.5f,0.5f,getWidth()-0.5f,getHeight()-0.5f),p);
        }
    }
    ImageView logoView(int size,int radius){
        ImageView iv=new ImageView(this); iv.setImageResource(R.drawable.logo);
        iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
        iv.setClipToOutline(true);
        iv.setOutlineProvider(new ViewOutlineProvider(){
            public void getOutline(View v,Outline o){ o.setRoundRect(0,0,v.getWidth(),v.getHeight(),dp(radius)); }
        });
        iv.setLayoutParams(new LinearLayout.LayoutParams(dp(size),dp(size)));
        return iv;
    }

    void loadAccounts(){
        accounts.clear();
        try{
            JSONArray a=new JSONArray(sp().getString("accounts","[]"));
            for(int i=0;i<a.length();i++) accounts.add(a.getJSONObject(i));
        }catch(Exception ignored){}
    }
    void saveAccounts(){
        JSONArray a=new JSONArray(); for(JSONObject o:accounts) a.put(o);
        sp().edit().putString("accounts",a.toString()).apply();
    }
    JSONObject byId(String id){
        for(JSONObject o:accounts) if(o.optString("id").equals(id)) return o; return null;
    }

    @Override protected void onCreate(Bundle b){
        super.onCreate(b); loadAccounts(); applyProxy();
        root=new FrameLayout(this); root.setBackgroundColor(BG);
        LinearLayout main=new LinearLayout(this); main.setOrientation(LinearLayout.VERTICAL);
        ScrollView scroll=new ScrollView(this); scroll.setFillViewport(true);
        page=new LinearLayout(this); page.setOrientation(LinearLayout.VERTICAL);
        page.setPadding(dp(16),dp(8),dp(16),dp(96));
        scroll.addView(page,new ScrollView.LayoutParams(-1,-2));
        main.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
        root.addView(main,new FrameLayout.LayoutParams(-1,-1));
        // iOS 风格悬浮胶囊底栏
        tabBar=new LinearLayout(this); tabBar.setOrientation(LinearLayout.HORIZONTAL);
        tabBar.setBackground(roundStroke(Color.parseColor("#E61C1C1E"),28,1,SEP));
        tabBar.setPadding(dp(6),dp(6),dp(6),dp(6)); tabBar.setElevation(dp(10));
        FrameLayout.LayoutParams tp=new FrameLayout.LayoutParams(-1,dp(64));
        tp.gravity=Gravity.BOTTOM; tp.leftMargin=dp(28); tp.rightMargin=dp(28); tp.bottomMargin=dp(18);
        root.addView(tabBar,tp);
        setContentView(root);
        show(0);
        checkUpdate(false);
        if(!sp().getBoolean("seen",false)){
            new AlertDialog.Builder(this).setTitle("欢迎使用 Muse")
                .setMessage("软件说明：这是全屏网页版 Muse 壳 App，首页 / 账号 / 关于三页。账号页登录 Muse 官网账号即可使用，左上角可打开解除等候网站，右上角可设置代理。\n\n制作者：慌我（抖音 @慌我）\n本 App 为第三方作品，不是 Meta 官方应用。")
                .setPositiveButton("知道了",(d,w)->sp().edit().putBoolean("seen",true).apply())
                .show();
        }
    }

    void buildTabBar(){
        tabBar.removeAllViews();
        String[][] tabs={{"⌂","首页"},{"◉","账号"},{"ⓘ","关于"}};
        for(int i=0;i<3;i++){
            final int idx=i;
            LinearLayout cell=new LinearLayout(this); cell.setOrientation(LinearLayout.VERTICAL);
            cell.setGravity(Gravity.CENTER);
            boolean sel=curTab==i;
            if(sel) cell.setBackground(round(Color.parseColor("#330A84FF"),22));
            TextView icon=tv(tabs[i][0],20,sel?BLUE:GRAY,false); icon.setGravity(Gravity.CENTER);
            TextView label=tv(tabs[i][1],11,sel?BLUE:GRAY,false); label.setGravity(Gravity.CENTER);
            cell.addView(icon); cell.addView(label);
            cell.setOnClickListener(v->show(idx));
            tabBar.addView(cell,new LinearLayout.LayoutParams(0,-1,1));
        }
    }

    void show(int tab){
        curTab=tab; closeWeb(); stopPreloads(); page.removeAllViews(); buildTabBar();
        if(tab==0) home(); else if(tab==1) accountsPage(); else about();
    }
    TextView navTitle(String s){
        TextView t=tv(s,32,Color.WHITE,true);
        t.setPadding(dp(2),dp(14),0,dp(4)); return t;
    }
    TextView sectionTitle(String s){
        TextView t=tv(s,13,GRAY,false); t.setPadding(dp(4),dp(20),0,dp(6)); return t;
    }

    String relative(long t){
        if(t==0) return "刚刚使用";
        long d=System.currentTimeMillis()-t;
        if(d<60000) return "刚刚";
        if(d<3600000) return (d/60000)+" 分钟前";
        if(d<86400000) return (d/3600000)+" 小时前";
        return new SimpleDateFormat("MM-dd HH:mm",Locale.CHINA).format(new Date(t));
    }
    boolean isDefault(JSONObject o){
        String def=sp().getString("defaultId","");
        if(!def.isEmpty()) return def.equals(o.optString("id"));
        return !accounts.isEmpty() && accounts.get(0)==o;
    }
    JSONObject defaultAccount(){
        JSONObject d=byId(sp().getString("defaultId",""));
        if(d!=null) return d;
        JSONObject best=null;
        for(JSONObject o:accounts) if(best==null||o.optLong("last")>best.optLong("last")) best=o;
        return best;
    }

    View accountCard(JSONObject o){
        LinearLayout c=new LinearLayout(this); c.setOrientation(LinearLayout.VERTICAL);
        c.setBackground(roundStroke(CARD,20,1,Color.parseColor("#2A2A2C")));
        c.setPadding(dp(14),dp(12),dp(14),dp(12));
        LinearLayout row=new LinearLayout(this); row.setGravity(Gravity.CENTER_VERTICAL);
        row.addView(logoView(48,11));
        LinearLayout mid=new LinearLayout(this); mid.setOrientation(LinearLayout.VERTICAL);
        mid.setPadding(dp(12),0,0,0);
        mid.addView(tv(o.optString("name","账号"),17,Color.WHITE,true));
        mid.addView(tv(o.optString("status","登录正常")+" · "+relative(o.optLong("last")),12,GRAY,false));
        row.addView(mid,new LinearLayout.LayoutParams(0,-2,1));
        if(isDefault(o)){
            TextView badge=tv("默认",11,BLUE,false);
            badge.setBackground(round(Color.parseColor("#2E0A84FF"),10));
            badge.setPadding(dp(8),dp(3),dp(8),dp(3)); row.addView(badge);
        }
        TextView del=tv("  🗑",17,RED,false); del.setPadding(dp(8),dp(4),dp(2),dp(4));
        del.setOnClickListener(v->confirmDelete(o)); row.addView(del);
        TextView more=tv("⋯",20,GRAY,true); more.setPadding(dp(8),dp(4),dp(4),dp(4));
        more.setOnClickListener(v->accountMenu(o)); row.addView(more);
        row.addView(tv("›",20,GRAY,false));
        c.addView(row);
        // 额度两列 + 进度条（同 iOS）
        LinearLayout q=new LinearLayout(this); q.setPadding(0,dp(10),0,0);
        LinearLayout left=new LinearLayout(this); left.setOrientation(LinearLayout.VERTICAL);
        left.addView(tv("本周免费额度",11,GRAY,false));
        left.addView(tv(o.optString("planValue","额度暂不可用"),13,Color.WHITE,false));
        LinearLayout right=new LinearLayout(this); right.setOrientation(LinearLayout.VERTICAL);
        right.addView(tv("额外额度",11,GRAY,false));
        right.addView(tv(o.optString("extraValue","额度暂不可用"),13,Color.WHITE,false));
        q.addView(left,new LinearLayout.LayoutParams(0,-2,1));
        q.addView(right,new LinearLayout.LayoutParams(0,-2,1));
        c.addView(q);
        ProgressBar pb=new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);
        pb.setMax(100); pb.setProgress(o.optInt("planUsed",0));
        pb.setProgressTintList(android.content.res.ColorStateList.valueOf(BLUE));
        pb.setProgressBackgroundTintList(android.content.res.ColorStateList.valueOf(CARD2));
        c.addView(pb,lp(-1,dp(5),8));
        c.setOnClickListener(v->openAccount(o));
        c.setOnLongClickListener(v->{
            ClipData data=ClipData.newPlainText("account",o.optString("id"));
            v.startDragAndDrop(data,new View.DragShadowBuilder(v),o,0);
            toast("拖到目标账号上松手排序");
            return true;
        });
        // 长按拖拽排序：拖动卡片上下移动
        c.setOnDragListener((v,event)->{
            if(event.getAction()==DragEvent.ACTION_DROP){
                Object local=event.getLocalState();
                if(local instanceof JSONObject){
                    JSONObject dragged=(JSONObject)local;
                    if(dragged!=o){
                        accounts.remove(dragged);
                        accounts.add(accounts.indexOf(o),dragged);
                        saveAccounts(); show(1); toast("排序已更新");
                    }
                }
                return true;
            }
            return event.getAction()==DragEvent.ACTION_DRAG_STARTED
                || event.getAction()==DragEvent.ACTION_DRAG_ENTERED
                || event.getAction()==DragEvent.ACTION_DRAG_LOCATION;
        });
        c.setLayoutParams(lp(-1,-2,12));
        return c;
    }

    void home(){
        LinearLayout center=new LinearLayout(this); center.setOrientation(LinearLayout.VERTICAL);
        center.setGravity(Gravity.CENTER_HORIZONTAL);
        ImageView logo=logoView(88,20);
        LinearLayout.LayoutParams lgp=new LinearLayout.LayoutParams(dp(88),dp(88));
        lgp.topMargin=dp(36); lgp.gravity=Gravity.CENTER_HORIZONTAL; logo.setLayoutParams(lgp);
        center.addView(logo);
        TextView name=tv("Muse",34,Color.WHITE,true); name.setGravity(Gravity.CENTER);
        center.addView(name,lp(-1,-2,14));
        TextView sub=tv("全屏网页版 Muse，登录一次就能用",15,GRAY,false);
        sub.setGravity(Gravity.CENTER); center.addView(sub,lp(-1,-2,6));
        page.addView(center);
        JSONObject cur=defaultAccount();
        LinearLayout card=new LinearLayout(this); card.setGravity(Gravity.CENTER_VERTICAL);
        card.setBackground(roundStroke(CARD,20,1,Color.parseColor("#2A2A2C")));
        card.setPadding(dp(16),dp(14),dp(16),dp(14));
        card.addView(logoView(44,10));
        LinearLayout mid=new LinearLayout(this); mid.setOrientation(LinearLayout.VERTICAL);
        mid.setPadding(dp(12),0,0,0);
        mid.addView(tv("默认账号",12,GRAY,false));
        mid.addView(tv(cur==null?"尚未登录":cur.optString("name","账号"),17,Color.WHITE,true));
        if(cur!=null) mid.addView(tv(cur.optString("status","登录正常")+" · "+relative(cur.optLong("last")),12,GRAY,false));
        card.addView(mid,new LinearLayout.LayoutParams(0,-2,1));
        TextView sw=tv(cur==null?"前往登录":"切换账号",13,BLUE,false);
        sw.setOnClickListener(v->show(1)); card.addView(sw);
        card.setOnClickListener(v->{ if(cur!=null) openAccount(cur); else show(1); });
        page.addView(card,lp(-1,-2,22));
        if(accounts.size()>1){
            page.addView(sectionTitle("全部账号"));
            for(JSONObject o:accounts) page.addView(accountCard(o));
        }
        TextView ver=tv("版本 "+VERSION,12,GRAY,false); ver.setGravity(Gravity.CENTER);
        page.addView(ver,lp(-1,-2,22));
    }

    void accountsPage(){
        LinearLayout top=new LinearLayout(this); top.setGravity(Gravity.CENTER_VERTICAL);
        TextView wait=tv("◷ 解除等候",13,BLUE,false);
        wait.setOnClickListener(v->openExternal(WAITLIST_URL));
        top.addView(wait);
        top.addView(new View(this),new LinearLayout.LayoutParams(0,1,1));
        TextView proxyBtn=tv(sp().getBoolean("proxyEnabled",false)?"🌐":"◎",20,BLUE,false);
        proxyBtn.setPadding(dp(10),dp(4),dp(10),dp(4));
        proxyBtn.setOnClickListener(v->proxyDialog()); top.addView(proxyBtn);
        TextView add=tv("⊕",26,BLUE,false); add.setPadding(dp(6),0,dp(2),0);
        add.setOnClickListener(v->addAccount()); top.addView(add);
        page.addView(top,lp(-1,-2,8));
        page.addView(navTitle("账号"));
        if(!accounts.isEmpty()){
            page.addView(sectionTitle("账号概览"));
            LinearLayout ov=new LinearLayout(this); ov.setOrientation(LinearLayout.VERTICAL);
            ov.setBackground(round(CARD,14)); ov.setPadding(dp(16),dp(12),dp(16),dp(12));
            int normal=0; JSONObject best=null;
            for(JSONObject o:accounts){
                if("登录正常".equals(o.optString("status","登录正常"))) normal++;
                if(o.has("planUsed")&&(best==null||o.optInt("planUsed")<best.optInt("planUsed"))) best=o;
            }
            LinearLayout r1=new LinearLayout(this);
            r1.addView(tv("👥 共 "+accounts.size()+" 个账号",15,Color.WHITE,false),
                    new LinearLayout.LayoutParams(0,-2,1));
            r1.addView(tv(normal==accounts.size()?"全部正常":normal+" 个正常 · "+(accounts.size()-normal)+" 个异常",
                    14,normal==accounts.size()?GREEN:Color.parseColor("#FF9F0A"),false));
            ov.addView(r1);
            View sep=new View(this); sep.setBackgroundColor(SEP); ov.addView(sep,lp(-1,1,10));
            if(best!=null){
                LinearLayout r2=new LinearLayout(this);
                r2.addView(tv("📊 周额度最多",15,Color.WHITE,false),new LinearLayout.LayoutParams(0,-2,1));
                r2.addView(tv(best.optString("name")+" · 剩余 "+(100-best.optInt("planUsed"))+"%",14,GRAY,false));
                ov.addView(r2,lp(-1,-2,10));
            }else ov.addView(tv("周额度读取中…",14,GRAY,false),lp(-1,-2,10));
            page.addView(ov);
        }
        if(accounts.isEmpty()){
            LinearLayout empty=new LinearLayout(this); empty.setOrientation(LinearLayout.VERTICAL);
            empty.setGravity(Gravity.CENTER_HORIZONTAL); empty.setPadding(0,dp(40),0,0);
            ImageView lg=logoView(64,14);
            LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(dp(64),dp(64));
            p.gravity=Gravity.CENTER_HORIZONTAL; lg.setLayoutParams(p); empty.addView(lg);
            TextView t=tv("还没有账号",17,Color.WHITE,true); t.setGravity(Gravity.CENTER);
            empty.addView(t,lp(-1,-2,14));
            TextView s=tv("点击右上角的“＋”添加账号。添加后可以查看本周免费额度和额外额度。",13,GRAY,false);
            s.setGravity(Gravity.CENTER); empty.addView(s,lp(-1,-2,6));
            page.addView(empty);
        }
        for(JSONObject o:accounts) page.addView(accountCard(o));
        if(!accounts.isEmpty())
            page.addView(tv("长按卡片可设默认 / 刷新额度 / 拖拽排序",12,GRAY,false),lp(-1,-2,16));
        startPreloads();
    }

    View groupRow(String icon,String title,Runnable action){
        LinearLayout r=new LinearLayout(this); r.setGravity(Gravity.CENTER_VERTICAL);
        r.setPadding(dp(16),dp(13),dp(16),dp(13));
        r.addView(tv(icon+"  ",16,BLUE,false));
        r.addView(tv(title,16,Color.WHITE,false),new LinearLayout.LayoutParams(0,-2,1));
        r.addView(tv("›",18,GRAY,false));
        if(action!=null) r.setOnClickListener(v->action.run());
        return r;
    }
    LinearLayout group(){
        LinearLayout g=new LinearLayout(this); g.setOrientation(LinearLayout.VERTICAL);
        g.setBackground(round(CARD,14)); return g;
    }
    void addSep(LinearLayout g){
        View s=new View(this); s.setBackgroundColor(SEP);
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,1); p.leftMargin=dp(48);
        g.addView(s,p);
    }

    void about(){
        page.addView(navTitle("关于"));
        LinearLayout head=group(); head.setOrientation(LinearLayout.HORIZONTAL);
        head.setGravity(Gravity.CENTER_VERTICAL); head.setPadding(dp(16),dp(12),dp(16),dp(12));
        head.addView(logoView(44,10));
        LinearLayout mid=new LinearLayout(this); mid.setOrientation(LinearLayout.VERTICAL);
        mid.setPadding(dp(12),0,0,0);
        mid.addView(tv("Muse",17,Color.WHITE,true));
        mid.addView(tv("版本 "+VERSION+" · 安卓版",14,GRAY,false));
        head.addView(mid); page.addView(head,lp(-1,-2,10));

        page.addView(sectionTitle("升级"));
        LinearLayout up=group();
        up.addView(groupRow("↻","检查更新",()->checkUpdate(true)));
        addSep(up);
        up.addView(groupRow("⬇","去下载新版本",()->openExternal(REPO_URL+"/releases/latest")));
        page.addView(up);

        page.addView(sectionTitle("设置 · 备份"));
        LinearLayout set=group();
        set.addView(groupRow("🌐","代理设置",this::proxyDialog)); addSep(set);
        set.addView(groupRow("⬆","导出备份",this::exportBackup)); addSep(set);
        set.addView(groupRow("⬇","导入备份",this::importBackup));
        page.addView(set);
        page.addView(tv("备份为 Muse 专属格式 .musebackup，包含账号和登录状态，请勿发给别人。",12,GRAY,false),lp(-1,-2,8));

        page.addView(sectionTitle("链接"));
        LinearLayout links=group();
        links.addView(groupRow("</>","开源仓库（GitHub）",()->openExternal(REPO_URL))); addSep(links);
        links.addView(groupRow("♪","作者抖音 @慌我",()->openExternal(DOUYIN_URL))); addSep(links);
        links.addView(groupRow("◷","解除等候网站",()->openExternal(WAITLIST_URL)));
        page.addView(links);
        page.addView(tv("本 App 是第三方网页壳，不是 Meta 官方应用。账号登录在 Muse 官网页面内完成。解除等候网站为第三方站点，填写邮箱和验证码前请自行判断风险。",12,GRAY,false),lp(-1,-2,20));
    }

    // 检查更新（同 iOS：有新版弹窗，前往下载 / 稍后安装后该版本不再弹）
    void checkUpdate(boolean manual){
        new Thread(()->{
            try{
                java.net.HttpURLConnection c=(java.net.HttpURLConnection)
                    new java.net.URL("https://api.github.com/repos/huangwo/muse-app/releases?per_page=20").openConnection();
                c.setConnectTimeout(6000); c.setReadTimeout(6000);
                c.setRequestProperty("Accept","application/vnd.github+json");
                StringBuilder sb=new StringBuilder();
                try(BufferedReader r=new BufferedReader(new InputStreamReader(c.getInputStream(),StandardCharsets.UTF_8))){
                    String line; while((line=r.readLine())!=null) sb.append(line);
                }
                JSONArray rels=new JSONArray(sb.toString());
                for(int i=0;i<rels.length();i++){
                    JSONObject rel=rels.getJSONObject(i);
                    String tag=rel.optString("tag_name");
                    if(!tag.startsWith("android-v")) continue;
                    String ver=tag.substring("android-v".length());
                    String notes=rel.optString("body","").trim();
                    String url=rel.optString("html_url",REPO_URL+"/releases");
                    runOnUiThread(()->{
                        if(ver.compareTo(VERSION)>0){
                            if(!manual && ver.equals(sp().getString("skipVersion",""))) return;
                            new AlertDialog.Builder(this).setTitle("有新版本 v"+ver)
                                .setMessage(notes.isEmpty()?"新版本已发布。":notes)
                                .setPositiveButton("前往下载",(d,w)->openExternal(url))
                                .setNegativeButton("稍后安装",(d,w)->
                                    sp().edit().putString("skipVersion",ver).apply())
                                .show();
                        }else if(manual) toast("已经是最新版本 v"+VERSION);
                    });
                    return;
                }
                if(manual) runOnUiThread(()->toast("已经是最新版本 v"+VERSION));
            }catch(Exception e){ if(manual) runOnUiThread(()->toast("检查更新失败，看一下网络")); }
        }).start();
    }
    void openExternal(String url){
        try{ startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(url))); }
        catch(Exception e){ toast("打不开链接"); }
    }

    void addAccount(){
        EditText input=new EditText(this); input.setHint("账号名字");
        input.setText("账号 "+(accounts.size()+1));
        new AlertDialog.Builder(this).setTitle("创建账号").setView(input)
            .setMessage("会打开 Muse 官方网页登录，这个账号单独一个容器，和其他账号互不干扰。")
            .setPositiveButton("创建并登录",(d,w)->{
                JSONObject o=new JSONObject();
                try{
                    o.put("id",UUID.randomUUID().toString());
                    String n=input.getText().toString().trim();
                    o.put("name",n.isEmpty()?"账号":n);
                    o.put("last",0); o.put("status","登录正常");
                }catch(Exception ignored){}
                accounts.add(o); saveAccounts(); openAccount(o);
            }).setNegativeButton("取消",null).show();
    }

    void accountMenu(JSONObject o){
        String[] items={"设置为默认账号","刷新额度","拖拽排序（长按后拖动）","上移","下移","重新登录","修改备注","复制账号标识","删除账号"};
        new AlertDialog.Builder(this).setTitle(o.optString("name","账号"))
            .setItems(items,(d,which)->{
                int i=accounts.indexOf(o);
                if(which==0){ sp().edit().putString("defaultId",o.optString("id")).apply();
                    accounts.remove(o); accounts.add(0,o); saveAccounts(); show(1); }
                else if(which==1){ show(1); toast("正在刷新额度…"); }
                else if(which==2) toast("在账号页长按卡片拖到目标位置松手");
                else if(which==3&&i>0){ Collections.swap(accounts,i,i-1); saveAccounts(); show(1); }
                else if(which==4&&i>=0&&i<accounts.size()-1){ Collections.swap(accounts,i,i+1); saveAccounts(); show(1); }
                else if(which==5) openAccount(o);
                else if(which==6){
                    EditText input=new EditText(this); input.setText(o.optString("name",""));
                    new AlertDialog.Builder(this).setTitle("修改备注").setView(input)
                        .setPositiveButton("保存",(dd,ww)->{
                            try{o.put("name",input.getText().toString().trim());}catch(Exception ignored){}
                            saveAccounts(); show(1);
                        }).setNegativeButton("取消",null).show();
                }
                else if(which==7){
                    ClipboardManager cm=(ClipboardManager)getSystemService(CLIPBOARD_SERVICE);
                    cm.setPrimaryClip(ClipData.newPlainText("id",o.optString("id"))); toast("已复制");
                }
                else if(which==8) confirmDelete(o);
            }).show();
    }

    void confirmDelete(JSONObject o){
        new AlertDialog.Builder(this).setTitle("删除账号")
            .setMessage("删除后，本应用保存的账号资料、本地会话和对应缓存会被清除。该操作不会自动退出 Muse 网站服务器上的登录状态。")
            .setPositiveButton("确认删除",(d,w)->{
                accounts.remove(o); saveAccounts();
                if(WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)){
                    try{ ProfileStore.getInstance().deleteProfile("acct_"+o.optString("id")); }
                    catch(Exception ignored){}
                }
                show(1); toast("已删除");
            }).setNegativeButton("取消",null).show();
    }

    // ---------- 额度 ----------
    class QuotaBridge {
        final String accountId;
        QuotaBridge(String id){ accountId=id; }
        @JavascriptInterface public void onQuota(String json){
            runOnUiThread(()->{
                try{
                    JSONObject d=new JSONObject(json);
                    JSONObject o=byId(accountId); if(o==null) return;
                    if(d.has("planValue")&&!d.isNull("planValue")) o.put("planValue",d.optString("planValue"));
                    if(d.has("planUsedPercent")&&!d.isNull("planUsedPercent")) o.put("planUsed",d.optInt("planUsedPercent"));
                    if(d.has("extraValue")&&!d.isNull("extraValue")) o.put("extraValue",d.optString("extraValue"));
                    o.put("quotaAt",System.currentTimeMillis()); o.put("status","登录正常");
                    saveAccounts();
                    if(webWrap==null&&(curTab==1||curTab==0)) show(curTab);
                }catch(Exception ignored){}
            });
        }
    }
    void setupWeb(WebView w,String accountId){
        WebSettings s=w.getSettings();
        s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true); s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportMultipleWindows(false); s.setAllowFileAccess(true);
        s.setLoadWithOverviewMode(true); s.setUseWideViewPort(true);
        w.addJavascriptInterface(new QuotaBridge(accountId),"MuseAndroid");
        if(WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)){
            String name="acct_"+accountId;
            ProfileStore store=ProfileStore.getInstance();
            Profile profile=store.getProfile(name);
            if(profile==null) profile=store.getOrCreateProfile(name);
            WebViewCompat.setProfile(w,profile.getName());
            profile.getCookieManager().setAcceptThirdPartyCookies(w,true);
        }else CookieManager.getInstance().setAcceptThirdPartyCookies(w,true);
        if(WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)){
            try{ WebViewCompat.addDocumentStartJavaScript(w,QuotaScript.SOURCE,
                    Collections.singleton("https://muse.ai")); }catch(Exception ignored){}
        }
    }
    void startPreloads(){
        stopPreloads();
        for(JSONObject o:accounts){
            WebView w=new WebView(this);
            setupWeb(w,o.optString("id"));
            w.setWebViewClient(new WebViewClient(){
                public void onPageFinished(WebView v,String url){
                    v.evaluateJavascript(QuotaScript.SOURCE,null);
                }
            });
            w.setLayoutParams(new FrameLayout.LayoutParams(2,2));
            w.setAlpha(0.01f);
            root.addView(w); preloads.add(w);
            w.loadUrl(MUSE_URL);
        }
        new Handler(Looper.getMainLooper()).postDelayed(this::stopPreloads,45000);
    }
    void stopPreloads(){
        for(WebView w:preloads){ try{ root.removeView(w); w.destroy(); }catch(Exception ignored){} }
        preloads.clear();
    }

    void openAccount(JSONObject o){
        closeWeb(); stopPreloads(); currentId=o.optString("id");
        try{ o.put("last",System.currentTimeMillis()); }catch(Exception ignored){}
        saveAccounts();
        web=new WebView(this); setupWeb(web,currentId);
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){
                String u=r.getUrl().toString();
                if(u.startsWith("http://")||u.startsWith("https://")) return false;
                openExternal(u); return true;
            }
            @Override public void onPageFinished(WebView v,String url){
                v.evaluateJavascript(QuotaScript.SOURCE,null);
            }
            @Override public void onReceivedError(WebView v,WebResourceRequest r,WebResourceError e){
                if(r.isForMainFrame()) toast("网络错误，请检查连接后刷新");
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> cb,
                    FileChooserParams params){
                if(fileCb!=null) fileCb.onReceiveValue(null);
                fileCb=cb;
                Intent pick=new Intent(Intent.ACTION_GET_CONTENT);
                pick.setType("image/*"); pick.addCategory(Intent.CATEGORY_OPENABLE);
                Intent cam=new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                try{
                    File dir=new File(getCacheDir(),"camera"); dir.mkdirs();
                    File f=new File(dir,"photo_"+System.currentTimeMillis()+".jpg");
                    cameraUri=FileProvider.getUriForFile(MainActivity.this,
                        "com.huangwo.museandroid.fileprovider",f);
                    cam.putExtra(MediaStore.EXTRA_OUTPUT,cameraUri);
                    cam.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION|Intent.FLAG_GRANT_READ_URI_PERMISSION);
                }catch(Exception e){ cameraUri=null; }
                Intent chooser=Intent.createChooser(pick,"上传图片");
                if(cameraUri!=null) chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS,new Intent[]{cam});
                try{ startActivityForResult(chooser,1001); }
                catch(Exception e){ fileCb=null; cb.onReceiveValue(null); toast("没有可用的相册/相机"); }
                return true;
            }
            @Override public void onPermissionRequest(PermissionRequest req){
                runOnUiThread(()->req.grant(req.getResources()));
            }
        });
        webWrap=new FrameLayout(this); webWrap.setBackgroundColor(BG);
        webWrap.addView(web,new FrameLayout.LayoutParams(-1,-1));
        // 圆形官方 M 悬浮按钮（同 iOS）
        CircleLogo fab=new CircleLogo(this,R.drawable.logo_circle);
        FrameLayout.LayoutParams fp=new FrameLayout.LayoutParams(dp(44),dp(44));
        fp.gravity=Gravity.BOTTOM|Gravity.END; fp.rightMargin=dp(14); fp.bottomMargin=dp(26);
        fab.setOnClickListener(v->new AlertDialog.Builder(this).setTitle("Muse")
            .setItems(new String[]{"刷新","返回账号列表"},(d,w)->{
                if(w==0&&web!=null) web.reload(); else { closeWeb(); show(1); }
            }).show());
        webWrap.addView(fab,fp);
        root.addView(webWrap,new FrameLayout.LayoutParams(-1,-1));
        tabBar.setVisibility(View.GONE);
        web.loadUrl(MUSE_URL);
    }
    void closeWeb(){
        if(webWrap!=null){ root.removeView(webWrap); webWrap=null; }
        if(web!=null){ web.stopLoading(); web.destroy(); web=null; }
        if(fileCb!=null){ fileCb.onReceiveValue(null); fileCb=null; }
        if(tabBar!=null) tabBar.setVisibility(View.VISIBLE);
    }

    // ---------- 代理 ----------
    void applyProxy(){
        if(!WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) return;
        try{
            if(sp().getBoolean("proxyEnabled",false)){
                String type=sp().getString("proxyType","http");
                String host=sp().getString("proxyHost",""); String port=sp().getString("proxyPort","");
                if(host.isEmpty()||port.isEmpty()) return;
                String rule=type+"://"+host+":"+port;
                ProxyConfig cfg=new ProxyConfig.Builder()
                    .addProxyRule(rule).addDirect().build();
                ProxyController.getInstance().setProxyOverride(cfg,
                    Executors.newSingleThreadExecutor(),()->{});
            }else{
                ProxyController.getInstance().clearProxyOverride(
                    Executors.newSingleThreadExecutor(),()->{});
            }
        }catch(Exception ignored){}
    }
    void proxyDialog(){
        LinearLayout form=new LinearLayout(this); form.setOrientation(LinearLayout.VERTICAL);
        form.setPadding(dp(20),dp(8),dp(20),0);
        Switch sw=new Switch(this); sw.setText("启用代理");
        sw.setChecked(sp().getBoolean("proxyEnabled",false)); form.addView(sw);
        Spinner type=new Spinner(this);
        type.setAdapter(new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,
                new String[]{"HTTP","SOCKS5"}));
        type.setSelection("socks5".equals(sp().getString("proxyType","http"))?1:0);
        form.addView(type);
        EditText host=new EditText(this); host.setHint("服务器地址，如 127.0.0.1");
        host.setText(sp().getString("proxyHost","")); form.addView(host);
        EditText port=new EditText(this); port.setHint("端口，如 7890");
        port.setInputType(android.text.InputType.TYPE_CLASS_NUMBER);
        port.setText(sp().getString("proxyPort","")); form.addView(port);
        TextView note=tv("应用级全局代理，所有账号共用。保存后重新打开账号生效。",12,GRAY,false);
        form.addView(note,lp(-1,-2,8));
        new AlertDialog.Builder(this).setTitle("代理设置").setView(form)
            .setPositiveButton("保存",(d,w)->{
                sp().edit().putBoolean("proxyEnabled",sw.isChecked())
                    .putString("proxyType",type.getSelectedItemPosition()==1?"socks5":"http")
                    .putString("proxyHost",host.getText().toString().trim())
                    .putString("proxyPort",port.getText().toString().trim()).apply();
                applyProxy(); toast("代理已保存，重新打开账号生效"); show(curTab);
            })
            .setNeutralButton("测试连接",(d,w)->{
                String h=host.getText().toString().trim(), p=port.getText().toString().trim();
                new Thread(()->{
                    String msg;
                    try(Socket s=new Socket()){ s.connect(new InetSocketAddress(h,Integer.parseInt(p)),4000); msg="连接成功"; }
                    catch(Exception e){ msg="连接失败，检查地址端口"; }
                    final String m=msg; runOnUiThread(()->toast(m));
                }).start();
            })
            .setNegativeButton("取消",null).show();
    }

    // ---------- 备份（与 iOS 同格式 MUSEBK01 + AES-GCM） ----------
    static SecretKey backupKey() throws Exception{
        byte[] hash=MessageDigest.getInstance("SHA-256")
            .digest("Muse-fish-huangwo-backup-v1-2026".getBytes(StandardCharsets.UTF_8));
        return new SecretKeySpec(hash,"AES");
    }
    static byte[] encryptBackup(byte[] plain) throws Exception{
        byte[] nonce=new byte[12]; new SecureRandom().nextBytes(nonce);
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE,backupKey(),new GCMParameterSpec(128,nonce));
        byte[] ct=c.doFinal(plain);
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        out.write("MUSEBK01".getBytes(StandardCharsets.UTF_8));
        out.write(nonce); out.write(ct);
        return out.toByteArray();
    }
    static byte[] decryptBackup(byte[] data) throws Exception{
        if(data.length<8+12+16) throw new Exception("bad");
        if(!"MUSEBK01".equals(new String(data,0,8,StandardCharsets.UTF_8))) throw new Exception("bad");
        byte[] nonce=Arrays.copyOfRange(data,8,20);
        byte[] ct=Arrays.copyOfRange(data,20,data.length);
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE,backupKey(),new GCMParameterSpec(128,nonce));
        return c.doFinal(ct);
    }
    android.webkit.CookieManager cookieManagerFor(String id){
        if(WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)){
            ProfileStore store=ProfileStore.getInstance();
            Profile p=store.getProfile("acct_"+id);
            if(p==null) p=store.getOrCreateProfile("acct_"+id);
            return p.getCookieManager();
        }
        return CookieManager.getInstance();
    }
    void exportBackup(){
        Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT);
        i.setType("application/octet-stream"); i.addCategory(Intent.CATEGORY_OPENABLE);
        i.putExtra(Intent.EXTRA_TITLE,"Muse备份.musebackup");
        startActivityForResult(i,2001);
    }
    void importBackup(){
        Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.setType("*/*"); i.addCategory(Intent.CATEGORY_OPENABLE);
        startActivityForResult(i,2002);
    }
    byte[] buildBackup() throws Exception{
        JSONObject rootObj=new JSONObject();
        rootObj.put("magic","MUSEAPP-BACKUP"); rootObj.put("version",1);
        rootObj.put("exportedAt",System.currentTimeMillis()/1000.0);
        JSONArray accs=new JSONArray(); JSONObject cookies=new JSONObject();
        for(JSONObject o:accounts){
            JSONObject a=new JSONObject();
            a.put("id",o.optString("id")); a.put("name",o.optString("name"));
            a.put("created",System.currentTimeMillis()/1000.0);
            a.put("status",o.optString("status","登录正常"));
            if(o.has("planValue")) a.put("planValue",o.optString("planValue"));
            if(o.has("planUsed")) a.put("planUsed",o.optInt("planUsed"));
            if(o.has("extraValue")) a.put("extraValue",o.optString("extraValue"));
            accs.put(a);
            JSONArray list=new JSONArray();
            String raw=cookieManagerFor(o.optString("id")).getCookie(MUSE_URL);
            if(raw!=null) for(String part:raw.split(";")){
                String[] kv=part.trim().split("=",2);
                if(kv.length==2){
                    JSONObject c=new JSONObject();
                    c.put("name",kv[0]); c.put("value",kv[1]);
                    c.put("domain","muse.ai"); c.put("path","/");
                    c.put("secure",true); c.put("httpOnly",false);
                    list.put(c);
                }
            }
            cookies.put(o.optString("id"),list);
        }
        rootObj.put("accounts",accs); rootObj.put("cookies",cookies);
        return encryptBackup(rootObj.toString().getBytes(StandardCharsets.UTF_8));
    }
    void restoreBackup(byte[] data) throws Exception{
        JSONObject rootObj=new JSONObject(new String(decryptBackup(data),StandardCharsets.UTF_8));
        if(!"MUSEAPP-BACKUP".equals(rootObj.optString("magic"))) throw new Exception("bad");
        JSONArray accs=rootObj.optJSONArray("accounts");
        JSONObject cookies=rootObj.optJSONObject("cookies");
        int added=0;
        if(accs!=null) for(int i=0;i<accs.length();i++){
            JSONObject a=accs.getJSONObject(i);
            if(byId(a.optString("id"))==null){
                JSONObject o=new JSONObject();
                o.put("id",a.optString("id")); o.put("name",a.optString("name","账号"));
                o.put("last",0); o.put("status",a.optString("status","登录正常"));
                if(a.has("planValue")) o.put("planValue",a.optString("planValue"));
                if(a.has("planUsed")) o.put("planUsed",a.optInt("planUsed"));
                if(a.has("extraValue")) o.put("extraValue",a.optString("extraValue"));
                accounts.add(o); added++;
            }
        }
        saveAccounts();
        if(cookies!=null){
            Iterator<String> keys=cookies.keys();
            while(keys.hasNext()){
                String id=keys.next(); JSONArray list=cookies.optJSONArray(id);
                if(list==null) continue;
                android.webkit.CookieManager cm=cookieManagerFor(id);
                for(int i=0;i<list.length();i++){
                    JSONObject c=list.getJSONObject(i);
                    StringBuilder sb=new StringBuilder();
                    sb.append(c.optString("name")).append("=").append(c.optString("value"));
                    sb.append("; Domain=").append(c.optString("domain","muse.ai"));
                    sb.append("; Path=").append(c.optString("path","/"));
                    if(c.optBoolean("secure")) sb.append("; Secure");
                    cm.setCookie(MUSE_URL,sb.toString());
                }
                cm.flush();
            }
        }
        toast("导入成功，共 "+(accs==null?0:accs.length())+" 个账号");
        show(1);
    }

    @Override protected void onActivityResult(int req,int res,Intent data){
        super.onActivityResult(req,res,data);
        if(req==1001&&fileCb!=null){
            Uri[] result=null;
            if(res==RESULT_OK){
                if(data!=null&&data.getData()!=null) result=new Uri[]{data.getData()};
                else if(cameraUri!=null) result=new Uri[]{cameraUri};
            }
            fileCb.onReceiveValue(result); fileCb=null; cameraUri=null;
        }else if(req==2001&&res==RESULT_OK&&data!=null&&data.getData()!=null){
            new Thread(()->{
                try(OutputStream os=getContentResolver().openOutputStream(data.getData())){
                    os.write(buildBackup());
                    runOnUiThread(()->toast("导出成功"));
                }catch(Exception e){ runOnUiThread(()->toast("导出失败")); }
            }).start();
        }else if(req==2002&&res==RESULT_OK&&data!=null&&data.getData()!=null){
            new Thread(()->{
                try(InputStream is=getContentResolver().openInputStream(data.getData())){
                    ByteArrayOutputStream bos=new ByteArrayOutputStream();
                    byte[] buf=new byte[8192]; int n;
                    while((n=is.read(buf))>0) bos.write(buf,0,n);
                    byte[] bytes=bos.toByteArray();
                    runOnUiThread(()->{
                        try{ restoreBackup(bytes); }
                        catch(Exception e){ toast("不是 Muse 备份文件"); }
                    });
                }catch(Exception e){ runOnUiThread(()->toast("导入失败")); }
            }).start();
        }
    }

    @Override public void onBackPressed(){
        if(web!=null&&web.canGoBack()) web.goBack();
        else if(webWrap!=null){ closeWeb(); show(1); }
        else super.onBackPressed();
    }
    @Override protected void onDestroy(){ stopPreloads(); closeWeb(); super.onDestroy(); }
}
