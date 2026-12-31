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
import java.text.SimpleDateFormat;
import java.util.*;

public class MainActivity extends Activity {
    static final String MUSE_URL = "https://muse.ai";
    static final String WAITLIST_URL = "https://zonghengmuse.xyz";
    static final String REPO_URL = "https://github.com/huangwo/muse-app";
    static final String DOUYIN_URL = "https://v.douyin.com/tXwtZT6Wh4o/";
    static final int BG = Color.BLACK, CARD = Color.parseColor("#1C1C1E"),
            BLUE = Color.parseColor("#0A84FF"), GRAY = Color.parseColor("#98989F"),
            RED = Color.parseColor("#FF453A");
    final List<JSONObject> accounts = new ArrayList<>();
    FrameLayout root; LinearLayout page; WebView web; FrameLayout webWrap;
    ValueCallback<Uri[]> fileCb; Uri cameraUri; String currentId;

    int dp(int v){ return (int)(v*getResources().getDisplayMetrics().density); }
    GradientDrawable round(int color,int r){ GradientDrawable d=new GradientDrawable(); d.setColor(color); d.setCornerRadius(dp(r)); return d; }
    TextView tv(String s,int size,int color,boolean bold){
        TextView t=new TextView(this); t.setText(s); t.setTextSize(size); t.setTextColor(color);
        if(bold) t.setTypeface(Typeface.DEFAULT_BOLD); return t;
    }
    Button btn(String s,int bg){
        Button b=new Button(this); b.setText(s); b.setTextColor(Color.WHITE); b.setAllCaps(false);
        b.setBackground(round(bg,14)); b.setPadding(dp(16),dp(10),dp(16),dp(10)); return b;
    }
    LinearLayout.LayoutParams lp(int w,int h,int top){
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(w,h); p.topMargin=dp(top); return p;
    }

    void loadAccounts(){
        accounts.clear();
        try{
            JSONArray a=new JSONArray(getSharedPreferences("muse",MODE_PRIVATE).getString("accounts","[]"));
            for(int i=0;i<a.length();i++) accounts.add(a.getJSONObject(i));
        }catch(Exception ignored){}
    }
    void saveAccounts(){
        JSONArray a=new JSONArray(); for(JSONObject o:accounts) a.put(o);
        getSharedPreferences("muse",MODE_PRIVATE).edit().putString("accounts",a.toString()).apply();
    }

    @Override protected void onCreate(Bundle b){
        super.onCreate(b); loadAccounts();
        root=new FrameLayout(this); root.setBackgroundColor(BG);
        LinearLayout main=new LinearLayout(this); main.setOrientation(LinearLayout.VERTICAL);
        ScrollView scroll=new ScrollView(this);
        page=new LinearLayout(this); page.setOrientation(LinearLayout.VERTICAL);
        page.setPadding(dp(20),dp(28),dp(20),dp(20));
        scroll.addView(page);
        main.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
        LinearLayout nav=new LinearLayout(this); nav.setBackgroundColor(CARD);
        String[] tabs={"首页","账号","关于"};
        for(int i=0;i<3;i++){
            final int idx=i; Button t=btn(tabs[i],CARD); t.setTextSize(16);
            t.setOnClickListener(v->show(idx));
            nav.addView(t,new LinearLayout.LayoutParams(0,dp(58),1));
        }
        main.addView(nav); root.addView(main); setContentView(root);
        show(0);
        if(!getSharedPreferences("muse",MODE_PRIVATE).getBoolean("seen",false)){
            new AlertDialog.Builder(this).setTitle("Muse")
                .setMessage("多账号 Muse 网页客户端，制作者：慌我。每个账号独立容器，互不串号。")
                .setPositiveButton("知道了",(d,w)->getSharedPreferences("muse",MODE_PRIVATE).edit().putBoolean("seen",true).apply())
                .show();
        }
    }

    void header(String title){
        LinearLayout row=new LinearLayout(this); row.setGravity(Gravity.CENTER_VERTICAL);
        ImageView logo=new ImageView(this); logo.setImageResource(R.drawable.logo);
        row.addView(logo,new LinearLayout.LayoutParams(dp(44),dp(44)));
        TextView t=tv("  "+title,26,Color.WHITE,true); row.addView(t);
        page.addView(row);
    }

    void show(int tab){
        closeWeb(); page.removeAllViews();
        if(tab==0) home(); else if(tab==1) accountsPage(); else about();
    }

    View accountCard(JSONObject o,boolean homeMode){
        LinearLayout c=new LinearLayout(this); c.setOrientation(LinearLayout.VERTICAL);
        c.setBackground(round(CARD,20)); c.setPadding(dp(18),dp(16),dp(18),dp(16));
        LinearLayout row=new LinearLayout(this); row.setGravity(Gravity.CENTER_VERTICAL);
        ImageView logo=new ImageView(this); logo.setImageResource(R.drawable.logo);
        row.addView(logo,new LinearLayout.LayoutParams(dp(48),dp(48)));
        LinearLayout mid=new LinearLayout(this); mid.setOrientation(LinearLayout.VERTICAL);
        mid.setPadding(dp(14),0,0,0);
        boolean isDefault = accounts.size()>0 && accounts.get(0)==o;
        mid.addView(tv(o.optString("name","账号")+(isDefault?"  · 默认":""),18,Color.WHITE,true));
        long last=o.optLong("last",0);
        String sub = last==0 ? "未使用过" : "最后使用 "+
            new SimpleDateFormat("MM-dd HH:mm",Locale.CHINA).format(new Date(last));
        mid.addView(tv(sub+" · 额度暂不可用",13,GRAY,false));
        row.addView(mid,new LinearLayout.LayoutParams(0,-2,1));
        if(!homeMode){
            Button del=btn("删除",RED); del.setTextSize(13);
            del.setOnClickListener(v->confirmDelete(o)); row.addView(del);
        }
        row.addView(tv("  ›",22,GRAY,false));
        c.addView(row);
        c.setOnClickListener(v->openAccount(o));
        c.setOnLongClickListener(v->{ accountMenu(o); return true; });
        LinearLayout.LayoutParams p=lp(-1,-2,14); c.setLayoutParams(p);
        return c;
    }

    void home(){
        header("Muse");
        if(accounts.isEmpty()){
            page.addView(tv("还没有账号，去「账号」页添加第一个吧",15,GRAY,false),lp(-1,-2,28));
        }else{
            page.addView(tv("全部账号，点卡片直接进入",14,GRAY,false),lp(-1,-2,18));
            for(JSONObject o:accounts) page.addView(accountCard(o,true));
        }
        page.addView(tv("v1.0.0 · 安卓版",13,GRAY,false),lp(-1,-2,28));
    }

    void accountsPage(){
        header("账号");
        LinearLayout overview=new LinearLayout(this); overview.setOrientation(LinearLayout.VERTICAL);
        overview.setBackground(round(CARD,20)); overview.setPadding(dp(18),dp(16),dp(18),dp(16));
        overview.addView(tv("账号概览",17,Color.WHITE,true));
        overview.addView(tv("共 "+accounts.size()+" 个账号 · 周额度读取中…",14,GRAY,false));
        page.addView(overview,lp(-1,-2,18));
        LinearLayout row=new LinearLayout(this);
        Button add=btn("＋ 添加账号",BLUE); add.setOnClickListener(v->addAccount());
        Button wait=btn("解除等候",CARD); wait.setOnClickListener(v->openExternal(WAITLIST_URL));
        row.addView(add,new LinearLayout.LayoutParams(0,-2,1));
        LinearLayout.LayoutParams wp=new LinearLayout.LayoutParams(0,-2,1); wp.leftMargin=dp(12);
        row.addView(wait,wp);
        page.addView(row,lp(-1,-2,16));
        if(accounts.isEmpty())
            page.addView(tv("暂无账号。添加后在 Muse 官方网页登录，每账号独立容器。",14,GRAY,false),lp(-1,-2,24));
        for(JSONObject o:accounts) page.addView(accountCard(o,false));
        page.addView(tv("长按账号卡片：设为默认（移到最上）/ 上移 / 下移 / 改备注 / 删除",12,GRAY,false),lp(-1,-2,18));
    }

    void about(){
        header("关于");
        String[][] items={
            {"检查更新 / 前往下载",REPO_URL+"/releases/latest"},
            {"开源仓库",REPO_URL},
            {"作者抖音 @慌我",DOUYIN_URL},
            {"解除等候",WAITLIST_URL}};
        for(String[] it:items){
            Button b=btn(it[0],CARD); b.setGravity(Gravity.CENTER_VERTICAL);
            b.setOnClickListener(v->openExternal(it[1]));
            page.addView(b,lp(-1,dp(56),14));
        }
        page.addView(tv("Muse 安卓版 v1.0.0\n多账号独立网页容器 · 深色主题\n备份文件等于账号钥匙，别发给别人。",14,GRAY,false),lp(-1,-2,24));
    }

    void openExternal(String url){
        try{ startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(url))); }
        catch(Exception e){ toast("打不开链接"); }
    }
    void toast(String s){ Toast.makeText(this,s,Toast.LENGTH_SHORT).show(); }

    void addAccount(){
        EditText input=new EditText(this); input.setHint("账号备注，如：大号");
        input.setTextColor(Color.WHITE);
        new AlertDialog.Builder(this).setTitle("创建独立网页会话").setView(input)
            .setPositiveButton("创建并登录",(d,w)->{
                JSONObject o=new JSONObject();
                try{
                    o.put("id",UUID.randomUUID().toString());
                    String n=input.getText().toString().trim();
                    o.put("name",n.isEmpty()?"账号 "+(accounts.size()+1):n);
                    o.put("last",0);
                }catch(Exception ignored){}
                accounts.add(o); saveAccounts(); openAccount(o);
            }).setNegativeButton("取消",null).show();
    }

    void accountMenu(JSONObject o){
        String[] items={"设置为默认账号","上移","下移","修改备注","重新登录（打开网页）","删除账号"};
        new AlertDialog.Builder(this).setTitle(o.optString("name","账号"))
            .setItems(items,(d,which)->{
                int i=accounts.indexOf(o);
                if(which==0){ accounts.remove(o); accounts.add(0,o); saveAccounts(); show(1); }
                else if(which==1&&i>0){ Collections.swap(accounts,i,i-1); saveAccounts(); show(1); }
                else if(which==2&&i>=0&&i<accounts.size()-1){ Collections.swap(accounts,i,i+1); saveAccounts(); show(1); }
                else if(which==3){
                    EditText input=new EditText(this); input.setText(o.optString("name",""));
                    new AlertDialog.Builder(this).setTitle("修改备注").setView(input)
                        .setPositiveButton("保存",(dd,ww)->{
                            try{o.put("name",input.getText().toString().trim());}catch(Exception ignored){}
                            saveAccounts(); show(1);
                        }).setNegativeButton("取消",null).show();
                }
                else if(which==4) openAccount(o);
                else if(which==5) confirmDelete(o);
            }).show();
    }

    void confirmDelete(JSONObject o){
        new AlertDialog.Builder(this).setTitle("删除账号？")
            .setMessage("只清除本机资料、会话和缓存，不会自动退出 Muse 服务器登录。")
            .setPositiveButton("删除",(d,w)->{
                accounts.remove(o); saveAccounts();
                if(WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)){
                    try{ ProfileStore.getInstance().deleteProfile("acct_"+o.optString("id")); }
                    catch(Exception ignored){}
                }
                show(1); toast("已删除");
            }).setNegativeButton("取消",null).show();
    }

    void openAccount(JSONObject o){
        closeWeb(); currentId=o.optString("id");
        try{ o.put("last",System.currentTimeMillis()); }catch(Exception ignored){}
        saveAccounts();
        web=new WebView(this);
        WebSettings s=web.getSettings();
        s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true); s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportMultipleWindows(false); s.setAllowFileAccess(true);
        s.setLoadWithOverviewMode(true); s.setUseWideViewPort(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web,true);
        if(WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)){
            String name="acct_"+currentId;
            ProfileStore store=ProfileStore.getInstance();
            Profile profile=store.getProfile(name);
            if(profile==null) profile=store.getOrCreateProfile(name);
            WebViewCompat.setProfile(web,profile.getName());
        }
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){
                String u=r.getUrl().toString();
                if(u.startsWith("http://")||u.startsWith("https://")) return false;
                openExternal(u); return true;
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
        Button fab=btn("M",BLUE); fab.setTextSize(18); fab.setTypeface(Typeface.DEFAULT_BOLD);
        FrameLayout.LayoutParams fp=new FrameLayout.LayoutParams(dp(52),dp(52));
        fp.gravity=Gravity.BOTTOM|Gravity.END; fp.rightMargin=dp(18); fp.bottomMargin=dp(28);
        fab.setOnClickListener(v->new AlertDialog.Builder(this).setTitle("Muse")
            .setItems(new String[]{"刷新","返回账号列表"},(d,w)->{
                if(w==0&&web!=null) web.reload(); else { closeWeb(); show(1); }
            }).show());
        webWrap.addView(fab,fp);
        root.addView(webWrap,new FrameLayout.LayoutParams(-1,-1));
        web.loadUrl(MUSE_URL);
    }

    void closeWeb(){
        if(webWrap!=null){ root.removeView(webWrap); webWrap=null; }
        if(web!=null){ web.stopLoading(); web.destroy(); web=null; }
        if(fileCb!=null){ fileCb.onReceiveValue(null); fileCb=null; }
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
        }
    }

    @Override public void onBackPressed(){
        if(web!=null&&web.canGoBack()) web.goBack();
        else if(webWrap!=null){ closeWeb(); show(1); }
        else super.onBackPressed();
    }
}
