package com.yemg.trevaliq;

import android.app.Activity;
import android.os.Bundle;
import android.graphics.Color;
import android.graphics.Typeface;
import android.view.Gravity;
import android.view.View;
import android.widget.*;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    private static final String API = "https://trevaliq-api-0con.onrender.com";
    private static final String PREFS = "trevaliq_session";
    private static final String TOKEN = "access_token";
    private final int bg = Color.rgb(7,17,31), panel = Color.rgb(16,31,49);
    private final int accent = Color.rgb(0,214,160), white = Color.WHITE, muted = Color.rgb(151,169,190);
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private LinearLayout root, content;
    private String token = "";
    private EditText emailField, passwordField, nameField, cexKeyField, cexSecretField, cexPassField, dexAddressField, dexLabelField, dexTokensField, dexContractsField;
    private int cexResultsStart = -1, dexResultsStart = -1;
    private Spinner exchangeSpinner, chainSpinner, networkSpinner;
    private CheckBox readOnlyCheck;
    private boolean registerMode = false;
    private String screen = "Inicio";

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(bg); getWindow().setNavigationBarColor(bg);
        token = getSharedPreferences(PREFS, MODE_PRIVATE).getString(TOKEN, "");
        if (token.isEmpty()) authPage(); else home("Inicio");
    }

    private void base(String title) {
        root = new LinearLayout(this); root.setOrientation(LinearLayout.VERTICAL); root.setBackgroundColor(bg);
        LinearLayout header = new LinearLayout(this); header.setPadding(dp(18),dp(14),dp(18),dp(14)); header.setGravity(Gravity.CENTER_VERTICAL);
        TextView brand = text("TREVALIQ  /  " + title,19,white,true); header.addView(brand);
        root.addView(header);
        ScrollView scroll = new ScrollView(this); content = new LinearLayout(this); content.setOrientation(LinearLayout.VERTICAL);
        content.setPadding(dp(18),dp(10),dp(18),dp(24)); scroll.addView(content);
        root.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
        setContentView(root);
    }

    private void authPage() {
        base("Acceso seguro");
        content.addView(text("Tu mercado. Tu estrategia. Tu control.",22,white,true));
        content.addView(text("Conecta tu cuenta TREVALIQ para gestionar conexiones CEX y seguimiento DEX.",14,muted,false));
        nameField = field("Nombre (solo para registro)");
        emailField = field("Correo electrónico");
        passwordField = field("Contraseña (mínimo 12 caracteres)"); passwordField.setInputType(129);
        if (registerMode) content.addView(nameField);
        content.addView(emailField); content.addView(passwordField);
        button(registerMode ? "CREAR CUENTA" : "INICIAR SESIÓN", () -> {
            String email=emailField.getText().toString().trim(), pass=passwordField.getText().toString();
            if (email.isEmpty() || pass.isEmpty() || (registerMode && nameField.getText().toString().trim().length()<2)) {
                toast("Completa los campos requeridos."); return;
            }
            JSONObject body=new JSONObject();
            try { body.put("email",email); body.put("password",pass); if(registerMode) body.put("name",nameField.getText().toString().trim()); } catch(Exception ignored){}
            String path=registerMode?"/auth/register":"/auth/login";
            buttonBusy(path,body,false, obj -> {
                token=obj.optString("accessToken","");
                if(token.isEmpty()){toast("El servidor no devolvió sesión.");return;}
                getSharedPreferences(PREFS,MODE_PRIVATE).edit().putString(TOKEN,token).apply();
                home("Inicio");
            });
        });
        button(registerMode ? "YA TENGO CUENTA · ENTRAR" : "CREAR CUENTA NUEVA", () -> { registerMode=!registerMode; authPage(); });
        content.addView(text("Las claves de exchanges solo se envían al backend cifrado. No se guardan en el teléfono.",12,muted,false));
    }

    private void home(String target) {
        screen=target; base(target);
        LinearLayout nav=new LinearLayout(this); nav.setBackgroundColor(panel); nav.setGravity(Gravity.CENTER);
        navItem(nav,"Inicio"); navItem(nav,"CEX"); navItem(nav,"DEX"); navItem(nav,"Salir");
        root.addView(nav,new LinearLayout.LayoutParams(-1,dp(56)));
        if("Inicio".equals(target)) dashboard();
        else if("CEX".equals(target)) cexPage();
        else if("DEX".equals(target)) dexPage();
    }

    private void dashboard() {
        content.addView(text("Centro de operaciones",24,white,true));
        content.addView(text("Backend: " + API,12,muted,false));
        card("CEX","Conecta Binance, Bybit, KuCoin u OKX con claves de solo lectura.","CEX");
        card("DEX","Supervisa direcciones públicas en Ethereum, BSC, Arbitrum, Base y Solana.","DEX");
        card("Seguridad","TREVALIQ no envía órdenes, no retira fondos y nunca solicita frases semilla.");
        button("COMPROBAR API Y BASE DE DATOS",()->{
            io.execute(()->{
                try { JSONObject a=request("GET","/health",null,false); JSONObject b=request("GET","/health/database",null,false);
                    runOnUiThread(()->{card("Estado API",a.toString()+"\n"+b.toString());toast("Comprobación terminada.");});
                } catch(Exception e){showError(e);}
            });
        });
    }

    private void cexPage() {
        content.addView(text("Exchanges centralizados",23,white,true));
        content.addView(text("Usa una API key con lectura únicamente. Desactiva trading, retiros y transferencias en el exchange.",13,muted,false));
        exchangeSpinner=spinner(new String[]{"binance","bybit","kucoin","okx"});
        content.addView(exchangeSpinner);
        cexKeyField=field("API Key"); cexSecretField=field("API Secret"); cexSecretField.setInputType(129); cexPassField=field("Passphrase (solo si el exchange la exige)"); cexPassField.setInputType(129);
        content.addView(cexKeyField); content.addView(cexSecretField); content.addView(cexPassField);
        readOnlyCheck=new CheckBox(this); readOnlyCheck.setText("Confirmo que la clave es SOLO LECTURA y no permite operar, retirar ni transferir.");
        readOnlyCheck.setTextColor(white); content.addView(readOnlyCheck);
        button("CONECTAR EXCHANGE",()->{
            if(!readOnlyCheck.isChecked()){toast("Confirma primero que la clave es solo lectura.");return;}
            String key=cexKeyField.getText().toString().trim(), secret=cexSecretField.getText().toString(), pass=cexPassField.getText().toString();
            if(key.isEmpty()||secret.isEmpty()){toast("API Key y API Secret son obligatorios.");return;}
            JSONObject body=new JSONObject();
            try{body.put("exchange",exchangeSpinner.getSelectedItem().toString());body.put("apiKey",key);body.put("apiSecret",secret);if(!pass.isEmpty())body.put("passphrase",pass);body.put("sandbox",false);body.put("attestReadOnly",true);}catch(Exception ignored){}
            cexKeyField.setText("");cexSecretField.setText("");cexPassField.setText("");
            buttonBusy("/cex/connections",body,true,obj->{toast("Exchange conectado.");loadCex();});
        });
        button("ACTUALIZAR CONEXIONES",this::loadCex);
        cexResultsStart=content.getChildCount();
        loadCex();
    }

    private void loadCex() {
        if(cexResultsStart>=0 && content.getChildCount()>cexResultsStart) content.removeViews(cexResultsStart,content.getChildCount()-cexResultsStart);
        apiAsync("GET","/cex/connections",null,obj->{
            content.addView(text("Conexiones registradas",18,accent,true));
            JSONArray arr=obj.optJSONArray("data"); if(arr==null && obj.has("connections"))arr=obj.optJSONArray("connections");
            if(arr==null){renderJson("Respuesta",obj);return;}
            if(arr.length()==0)content.addView(text("Todavía no hay exchanges conectados.",14,muted,false));
            for(int i=0;i<arr.length();i++){
                JSONObject c=arr.optJSONObject(i); if(c==null)continue;
                String id=c.optString("id","");
                card(c.optString("exchange","Exchange").toUpperCase()+" · "+c.optString("status",""),
                    "Permisos: "+c.optJSONObject("permissions")+"\nID: "+id);
                if(!id.isEmpty()){
                    button("BALANCES · "+c.optString("exchange"),()->fetchCex(id,"balances"));
                    button("PRECIOS",()->fetchCex(id,"prices"));
                    button("POSICIONES",()->fetchCex(id,"positions"));
                    button("ÓRDENES ABIERTAS",()->fetchCex(id,"orders"));
                    button("HISTORIAL",()->fetchCex(id,"history"));\n                    button("REVOCAR CONEXIÓN",()->new android.app.AlertDialog.Builder(this).setTitle("Revocar conexión").setMessage("Se eliminará la credencial cifrada de TREVALIQ. También debes borrar la API key desde el exchange.").setNegativeButton("Cancelar",null).setPositiveButton("Revocar",(d,w)->apiAsync("DELETE","/cex/connections/"+id,null,res->{toast("Conexión revocada.");loadCex();})).show());
                }
            }
        });
    }

    private void fetchCex(String id,String method) {
        apiAsync("GET","/cex/connections/"+id+"/"+method,null,obj->renderJson("Resultado CEX · "+method,obj));
    }

    private void dexPage() {
        content.addView(text("Seguimiento DEX",23,white,true));
        content.addView(text("Registra solo direcciones públicas. Nunca pegues claves privadas ni frases semilla.",13,muted,false));
        chainSpinner=spinner(new String[]{"ethereum","bsc","arbitrum","base","solana"});
        networkSpinner=spinner(new String[]{"mainnet","testnet"});
        content.addView(text("Red",13,muted,true));content.addView(chainSpinner);
        content.addView(text("Entorno",13,muted,true));content.addView(networkSpinner);
        dexAddressField=field("Dirección pública de wallet"); dexLabelField=field("Etiqueta opcional");
        dexTokensField=field("Contratos de tokens ERC-20 separados por coma (opcional)");
        dexContractsField=field("Contratos para vigilar actividad separados por coma (opcional)");
        content.addView(dexAddressField);content.addView(dexLabelField);content.addView(dexTokensField);content.addView(dexContractsField);
        button("AÑADIR DIRECCIÓN PÚBLICA",()->{
            String address=dexAddressField.getText().toString().trim();
            if(address.isEmpty()){toast("Introduce una dirección pública.");return;}
            JSONObject body=new JSONObject();
            try{body.put("chain",chainSpinner.getSelectedItem().toString());body.put("network",networkSpinner.getSelectedItem().toString());body.put("address",address);body.put("label",dexLabelField.getText().toString().trim());JSONArray tokenRefs=new JSONArray(); for(String tokenAddress:dexTokensField.getText().toString().split(",")){String v=tokenAddress.trim();if(!v.isEmpty()){JSONObject t=new JSONObject();t.put("address",v);tokenRefs.put(t);}} JSONArray contracts=new JSONArray(); for(String contractAddress:dexContractsField.getText().toString().split(",")){String v=contractAddress.trim();if(!v.isEmpty())contracts.put(v);} body.put("tokens",tokenRefs);body.put("contracts",contracts);}catch(Exception ignored){}
            buttonBusy("/dex/watches",body,true,obj->{dexAddressField.setText("");dexLabelField.setText("");dexTokensField.setText("");dexContractsField.setText("");toast("Dirección añadida.");loadDex();});
        });
        button("ACTUALIZAR DIRECCIONES",this::loadDex);
        dexResultsStart=content.getChildCount();
        loadDex();
    }

    private void loadDex() {
        if(dexResultsStart>=0 && content.getChildCount()>dexResultsStart) content.removeViews(dexResultsStart,content.getChildCount()-dexResultsStart);
        apiAsync("GET","/dex/watches",null,obj->{
            content.addView(text("Direcciones vigiladas",18,accent,true));
            JSONArray arr=obj.optJSONArray("data"); if(arr==null)arr=obj.optJSONArray("watches");
            if(arr==null){renderJson("Respuesta DEX",obj);return;}
            if(arr.length()==0)content.addView(text("No hay direcciones registradas.",14,muted,false));
            for(int i=0;i<arr.length();i++){
                JSONObject w=arr.optJSONObject(i);if(w==null)continue;
                String id=w.optString("id","");
                card(w.optString("label",w.optString("chain","Wallet"))+" · "+w.optString("network",""),
                    w.optString("address","")+"\nEstado: "+w.optString("status",""));
                if(!id.isEmpty()){button("CONSULTAR AHORA · "+w.optString("chain",""),()->apiAsync("POST","/dex/watches/"+id+"/poll",new JSONObject(),res->renderJson("Resultado DEX",res)));button("ELIMINAR SEGUIMIENTO",()->new android.app.AlertDialog.Builder(this).setTitle("Eliminar seguimiento").setMessage("Se dejará de consultar esta dirección pública.").setNegativeButton("Cancelar",null).setPositiveButton("Eliminar",(d,wg)->apiAsync("DELETE","/dex/watches/"+id,null,res->{toast("Seguimiento eliminado.");loadDex();})).show());}
            }
        });
    }

    private void apiAsync(String method,String path,JSONObject body,OnResult success) {
        io.execute(()->{try{JSONObject obj=request(method,path,body,true);runOnUiThread(()->success.done(obj));}
            catch(Exception e){showError(e);}});
    }

    private void buttonBusy(String path,JSONObject body,boolean auth,OnResult success) {
        io.execute(()->{try{JSONObject obj=request("POST",path,body,auth);runOnUiThread(()->success.done(obj));}
            catch(Exception e){showError(e);}});
    }

    private JSONObject request(String method,String path,JSONObject body,boolean auth) throws Exception {
        HttpURLConnection c=(HttpURLConnection)new URL(API+path).openConnection();
        c.setRequestMethod(method);c.setConnectTimeout(18000);c.setReadTimeout(25000);c.setRequestProperty("Accept","application/json");
        if(body!=null){c.setDoOutput(true);c.setRequestProperty("Content-Type","application/json; charset=utf-8");try(OutputStream os=c.getOutputStream()){os.write(body.toString().getBytes(StandardCharsets.UTF_8));}}
        if(auth && !token.isEmpty())c.setRequestProperty("Authorization","Bearer "+token);
        int code=c.getResponseCode();InputStream is=code>=200&&code<300?c.getInputStream():c.getErrorStream();
        StringBuilder out=new StringBuilder();if(is!=null)try(BufferedReader br=new BufferedReader(new InputStreamReader(is,StandardCharsets.UTF_8))){String line;while((line=br.readLine())!=null)out.append(line);}
        c.disconnect();
        JSONObject result;
        if(out.length()==0) result=new JSONObject();
        else if(out.charAt(0)=='[') { result=new JSONObject(); result.put("data",new JSONArray(out.toString())); }
        else result=new JSONObject(out.toString());
        if(code==401 && auth){runOnUiThread(()->{token="";getSharedPreferences(PREFS,MODE_PRIVATE).edit().clear().apply();authPage();});}
        if(code<200||code>=300)throw new IOException(result.optString("message",result.optString("error", "HTTP "+code))+" (HTTP "+code+")");
        return result;
    }

    private void showError(Exception e) { runOnUiThread(()->toast(e.getMessage()==null?"Error de conexión":e.getMessage())); }
    private void renderJson(String title,JSONObject obj) { content.addView(text(title,16,accent,true));content.addView(text(obj.toString(),12,white,false)); }
    private void card(String title,String description) {
        LinearLayout box=new LinearLayout(this);box.setOrientation(LinearLayout.VERTICAL);box.setPadding(dp(15),dp(13),dp(15),dp(13));box.setBackgroundColor(panel);
        box.addView(text(title,16,white,true));TextView d=text(description,12,muted,false);d.setPadding(0,dp(6),0,0);box.addView(d);
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.bottomMargin=dp(10);content.addView(box,p);
    }
    private void card(String title,String description,String destination) {card(title,description);button("ABRIR "+destination,()->home(destination));}
    private EditText field(String hint) {EditText e=new EditText(this);e.setSingleLine(true);e.setHint(hint);e.setHintTextColor(muted);e.setTextColor(white);e.setPadding(dp(12),dp(7),dp(12),dp(7));return e;}
    private Spinner spinner(String[] values) {Spinner s=new Spinner(this);ArrayAdapter<String>a=new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,values);s.setAdapter(a);return s;}
    private void button(String label,Runnable action) {Button b=new Button(this);b.setText(label);b.setTextColor(bg);b.setBackgroundTintList(android.content.res.ColorStateList.valueOf(accent));b.setOnClickListener(v->action.run());LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.bottomMargin=dp(9);content.addView(b,p);}
    private void navItem(LinearLayout nav,String label) {TextView t=text(label,12,white,true);t.setGravity(Gravity.CENTER);t.setOnClickListener(v->{if("Salir".equals(label)){token="";getSharedPreferences(PREFS,MODE_PRIVATE).edit().clear().apply();authPage();}else home(label);});nav.addView(t,new LinearLayout.LayoutParams(0,-1,1));}
    private TextView text(String value,int size,int color,boolean bold) {TextView t=new TextView(this);t.setText(value);t.setTextSize(size);t.setTextColor(color);if(bold)t.setTypeface(Typeface.DEFAULT,Typeface.BOLD);return t;}
    private int dp(int n){return (int)(n*getResources().getDisplayMetrics().density+0.5f);}
    private void toast(String s){Toast.makeText(this,s,Toast.LENGTH_LONG).show();}
    private interface OnResult {void done(JSONObject obj);}
    @Override protected void onDestroy(){super.onDestroy();io.shutdown();}
    @Override public void onBackPressed(){if(!token.isEmpty()&&!"Inicio".equals(screen))home("Inicio");else super.onBackPressed();}
}
