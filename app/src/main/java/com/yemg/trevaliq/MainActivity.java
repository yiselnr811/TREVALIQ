package com.yemg.trevaliq;

import android.app.Activity;
import android.os.Bundle;
import android.graphics.Color;
import android.graphics.Typeface;
import android.view.Gravity;
import android.view.View;
import android.widget.*;
import com.yemg.trevaliq.security.LocalSecretVault;
import com.yemg.trevaliq.trading.dex.HyperliquidOrderService;
import com.yemg.trevaliq.trading.dex.SoDexTradingService;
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
        emailField = field("Correo electrónico"); emailField.setInputType(33);
        passwordField = field("Contraseña (mínimo 12 caracteres)"); passwordField.setInputType(129);
        final boolean[] passwordVisible = {false};
        Button visibilityButton = new Button(this);
        visibilityButton.setText("MOSTRAR CONTRASEÑA");
        visibilityButton.setTextColor(bg);
        visibilityButton.setBackgroundTintList(android.content.res.ColorStateList.valueOf(accent));
        visibilityButton.setOnClickListener(v -> {
            passwordVisible[0] = !passwordVisible[0];
            passwordField.setInputType(passwordVisible[0] ? 1 : 129);
            passwordField.setSelection(passwordField.getText().length());
            visibilityButton.setText(passwordVisible[0] ? "OCULTAR CONTRASEÑA" : "MOSTRAR CONTRASEÑA");
        });
        if (registerMode) content.addView(nameField);
        content.addView(emailField); content.addView(passwordField); content.addView(visibilityButton);
        button(registerMode ? "CREAR CUENTA" : "INICIAR SESIÓN", () -> {
            String email=emailField.getText().toString().trim(), pass=passwordField.getText().toString();
            if (email.isEmpty() || pass.isEmpty() || (registerMode && nameField.getText().toString().trim().length()<2)) {
                toast("Completa el correo, la contraseña y un nombre de al menos 2 caracteres."); return;
            }
            if (registerMode && pass.length() < 12) {
                toast("La contraseña debe tener al menos 12 caracteres para crear la cuenta."); return;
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
        navItem(nav,"Inicio"); navItem(nav,"CEX"); navItem(nav,"DEX"); navItem(nav,"Trading"); navItem(nav,"SMS"); navItem(nav,"Salir");
        root.addView(nav,new LinearLayout.LayoutParams(-1,dp(56)));
        if("Inicio".equals(target)) dashboard();
        else if("CEX".equals(target)) cexPage();
        else if("DEX".equals(target)) dexPage();
        else if("Trading seguro".equals(target)) secureTradingKeysPage();
        else if("SMS".equals(target)) smsPage();
    }

    private void dashboard() {
        content.addView(text("Centro de operaciones",24,white,true));
        content.addView(text("Backend: " + API,12,muted,false));
        card("CEX · Trading en exchanges centralizados","Conecta Binance, Bybit, KuCoin, OKX, MEXC o WEEX. Puedes consultar el mercado y enviar órdenes Spot o de futuros cuando la API Key tenga permiso de trading.","CEX");
        card("DEX · Hyperliquid y SoDEX","Selecciona el protocolo activo y el entorno real o de prueba antes de consultar u operar.","DEX");
        card("Seguridad","TREVALIQ puede enviar órdenes de compra/venta con tu autorización. No solicita permisos de retiro ni transferencia y nunca pide frases semilla.");
        card("Trading seguro","Almacena las claves de Hyperliquid y SoDEX localmente con Android Keystore.","Trading seguro");
        button("COMPROBAR API Y BASE DE DATOS",()->{
            io.execute(()->{
                try { JSONObject a=request("GET","/health",null,false); JSONObject b=request("GET","/health/database",null,false);
                    runOnUiThread(()->{renderJson("Estado API",a);renderJson("Base de datos",b);toast("Comprobación terminada.");});
                } catch(Exception e){showError(e);}
            });
        });
    }

    private void cexPage() {
        content.addView(text("CEX · Exchanges centralizados",23,white,true));
        content.addView(text("CEX significa exchange centralizado: una empresa administra la plataforma y sus operaciones. Selecciona Binance, Bybit, KuCoin, OKX, MEXC o WEEX. SPOT es compra/venta directa de la moneda; FUTUROS/PERPETUOS son contratos sobre el precio y pueden implicar apalancamiento y liquidación.",14,muted,false));
        content.addView(text("Esta conexión no es de solo lectura: autoriza operaciones Spot y/o contratos según las funciones disponibles del exchange. La clave debe permitir trading, pero NO retiros ni transferencias. Si el exchange no permite comprobar el permiso, TREVALIQ te pedirá confirmarlo y lo identificará como no verificado.",13,muted,false));
        exchangeSpinner=spinner(new String[]{"Binance","Bybit","KuCoin","OKX","MEXC","WEEX"});
        content.addView(exchangeSpinner);
        cexKeyField=field("API Key"); cexSecretField=field("API Secret"); cexSecretField.setInputType(129); cexPassField=field("Passphrase (WEEX obligatoria; OKX/KuCoin si aplica)"); cexPassField.setInputType(129);
        content.addView(cexKeyField); content.addView(cexSecretField); content.addView(cexPassField);
        readOnlyCheck=new CheckBox(this); readOnlyCheck.setText("AUTORIZO operaciones reales desde TREVALIQ. Confirmo que la API Key permite trading y tiene desactivados retiros y transferencias.");
        readOnlyCheck.setTextColor(white); content.addView(readOnlyCheck);
        button("CONECTAR EXCHANGE",()->{
            if(!readOnlyCheck.isChecked()){toast("Confirma el permiso para trading real y que retiros/transferencias están desactivados.");return;}
            String key=cexKeyField.getText().toString().trim(), secret=cexSecretField.getText().toString(), pass=cexPassField.getText().toString();
            if(key.isEmpty()||secret.isEmpty()){toast("API Key y API Secret son obligatorios.");return;}
            JSONObject body=new JSONObject();
            try{body.put("exchange",exchangeSpinner.getSelectedItem().toString().toLowerCase());body.put("apiKey",key);body.put("apiSecret",secret);if(!pass.isEmpty())body.put("passphrase",pass);body.put("sandbox",false);body.put("attestTrading",true);}catch(Exception ignored){}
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
                JSONObject permissions=c.optJSONObject("permissions");
                String permissionSummary=permissions!=null&&permissions.optBoolean("verified")
                    ?"Permisos verificados por el exchange: "+formatValue(permissions)
                    :"El exchange no permite verificar todos los permisos desde su API. Comprueba en su panel que trading esté activo y retiros/transferencias desactivados.";
                card("ESTÁS EN: "+c.optString("exchange","Exchange").toUpperCase()+" · Estado: "+c.optString("status","no informado"),
                    "Trading autorizado en TREVALIQ: "+(c.optBoolean("tradingAuthorized")?"SÍ · confirmado":"NO · revoca y vuelve a conectar")+
                    "\n"+permissionSummary+"\nID: "+id);
                if(!id.isEmpty()){
                    button("VER SALDOS · "+c.optString("exchange","").toUpperCase(),()->fetchCex(id,"balances",c.optString("exchange","")));
                    button("VER PRECIOS DEL MERCADO",()->fetchCex(id,"prices",c.optString("exchange","")));
                    button("VER POSICIONES ABIERTAS",()->fetchCex(id,"positions",c.optString("exchange","")));
                    button("VER ÓRDENES PENDIENTES",()->fetchCex(id,"orders",c.optString("exchange","")));
                    button("COMPRAR / VENDER MONEDAS (SPOT)",()->showLiveOrderDialog(id,c.optString("exchange","")));
                    button("VER POSICIONES EN FUTUROS / PERPETUOS",()->apiAsync("GET","/cex/connections/"+id+"/contracts/positions",null,contractPositions->renderJson("Posiciones de contratos · "+c.optString("exchange",""),contractPositions)));
                    button("VER ÓRDENES PENDIENTES DE FUTUROS / PERPETUOS",()->apiAsync("GET","/cex/connections/"+id+"/contracts/orders",null,contractOrders->renderJson("Órdenes de contratos · "+c.optString("exchange",""),contractOrders)));
                    button("ABRIR / CERRAR POSICIÓN EN FUTUROS / PERPETUOS",()->showContractOrderDialog(id,c.optString("exchange","")));
                    button("VER HISTORIAL DE OPERACIONES",()->fetchCex(id,"history",c.optString("exchange","")));
                    button("REVOCAR CONEXIÓN",()->new android.app.AlertDialog.Builder(this).setTitle("Revocar conexión").setMessage("Se eliminará la credencial cifrada de TREVALIQ. También debes borrar la API key desde el exchange.").setNegativeButton("Cancelar",null).setPositiveButton("Revocar",(d,w)->apiAsync("DELETE","/cex/connections/"+id,null,res->{toast("Conexión revocada.");loadCex();})).show());
                }
            }
        });
    }

    private void showLiveOrderDialog(String id,String exchange) {
        LinearLayout form=new LinearLayout(this);form.setOrientation(LinearLayout.VERTICAL);form.setPadding(dp(16),dp(8),dp(16),dp(8));
        EditText symbol=field("Par, ej. BTCUSDT");EditText side=field("Operación: buy (comprar) o sell (vender)");side.setText("buy");EditText type=field("Ejecución: market (precio disponible) o limit (tu precio)");type.setText("market");EditText qty=field("Cantidad base (decimal)");EditText price=field("Precio LIMIT (solo limit)");EditText cid=field("ID cliente único (idempotencia)");cid.setText("tv-"+System.currentTimeMillis());
        form.addView(symbol);form.addView(side);form.addView(type);form.addView(qty);form.addView(price);form.addView(cid);
        new android.app.AlertDialog.Builder(this).setTitle("Orden Spot REAL · "+exchange.toUpperCase()).setMessage("Esto enviará una orden real al exchange. Comprueba par, lado, cantidad y precio.").setView(form).setNegativeButton("Cancelar",null).setPositiveButton("REVISAR Y CONFIRMAR", (d,w)->{
            String sym=symbol.getText().toString().trim().toUpperCase(), sd=side.getText().toString().trim().toLowerCase(), tp=type.getText().toString().trim().toLowerCase(), q=qty.getText().toString().trim(), p=price.getText().toString().trim(), clientId=cid.getText().toString().trim();
            if(!sym.matches("[A-Z0-9]{3,30}")||!sd.matches("buy|sell")||!tp.matches("market|limit")||clientId.length()<3){toast("Par, lado, tipo o ID de cliente inválido.");return;}try{if(!(Double.parseDouble(q)>0)||("limit".equals(tp)&&!(Double.parseDouble(p)>0))){toast("Cantidad y precio LIMIT deben ser positivos.");return;}}catch(Exception ex){toast("Cantidad/precio no válidos.");return;}
            new android.app.AlertDialog.Builder(this).setTitle("CONFIRMACIÓN FINAL DE TRADING REAL").setMessage(sd.toUpperCase()+" "+q+" "+sym+" · "+tp.toUpperCase()+("limit".equals(tp)?" @ "+p:" MARKET")+"\nLa orden se transmitirá al exchange y puede ejecutarse inmediatamente.").setNegativeButton("No enviar",null).setPositiveButton("ENVIAR ORDEN REAL",(dd,ww)->{
                JSONObject body=new JSONObject();try{body.put("symbol",sym);body.put("side",sd);body.put("type",tp);body.put("quantity",Double.parseDouble(q));if("limit".equals(tp))body.put("price",Double.parseDouble(p));body.put("clientOrderId",clientId);body.put("confirmLive",true);}catch(Exception ignored){}
                apiAsync("POST","/cex/connections/"+id+"/orders",body,obj->renderOrderResult(id,exchange,obj));
            }).show();
        }).show();
    }
    private void showContractOrderDialog(String id,String exchange) {
        LinearLayout form=new LinearLayout(this);form.setOrientation(LinearLayout.VERTICAL);form.setPadding(dp(16),dp(8),dp(16),dp(8));
        EditText symbol=field("Contrato (ej. BTCUSDT / BTC-USDT-SWAP / XBTUSDTM / BTC_USDT)");
        EditText side=field("Acción: buy = comprar / sell = vender");side.setText("buy");
        EditText positionSide=field("Dirección: long = apostar a subida / short = apostar a bajada");positionSide.setText("long");
        EditText type=field("Tipo: market = precio disponible / limit = precio que indicas");type.setText("market");
        EditText qty=field("Cantidad de contratos (unidad definida por el exchange)");
        EditText price=field("Precio LIMIT (solo limit)");
        EditText leverage=field("Apalancamiento (2x = controlas el doble; aumenta el riesgo)");leverage.setText("2");
        EditText margin=field("Margen: isolated = separado / cross = compartido");margin.setText("isolated");
        EditText positionMode=field("Modo: one-way = una dirección / hedge = LONG y SHORT");positionMode.setText("one-way");
        EditText takeProfit=field("Take Profit = precio objetivo para cerrar con ganancia (opcional)");
        EditText stopLoss=field("Stop Loss = precio para limitar pérdidas (opcional)");
        EditText cid=field("ID cliente único");cid.setText("tvf-"+System.currentTimeMillis());
        CheckBox reduceOnly=new CheckBox(this);reduceOnly.setText("SOLO REDUCIR / CERRAR una posición existente (reduce-only)");reduceOnly.setTextColor(white);
        form.addView(symbol);form.addView(side);form.addView(positionSide);form.addView(type);form.addView(qty);form.addView(price);
        form.addView(leverage);form.addView(margin);form.addView(positionMode);form.addView(takeProfit);form.addView(stopLoss);form.addView(reduceOnly);form.addView(cid);
        new android.app.AlertDialog.Builder(this).setTitle("FUTUROS / PERPETUOS · "+exchange.toUpperCase())
            .setMessage("Operación real con apalancamiento. Comprueba contrato, dirección, margen, cantidad y riesgo de liquidación.")
            .setView(form).setNegativeButton("Cancelar",null).setPositiveButton("REVISAR OPERACIÓN",(d,w)->{
                String sym=symbol.getText().toString().trim().toUpperCase(),sd=side.getText().toString().trim().toLowerCase(),
                    ps=positionSide.getText().toString().trim().toLowerCase(),tp=type.getText().toString().trim().toLowerCase(),
                    q=qty.getText().toString().trim(),pr=price.getText().toString().trim(),lev=leverage.getText().toString().trim(),
                    mm=margin.getText().toString().trim().toLowerCase(),pm=positionMode.getText().toString().trim().toLowerCase(),
                    tpp=takeProfit.getText().toString().trim(),sll=stopLoss.getText().toString().trim(),clientId=cid.getText().toString().trim();
                if(sym.isEmpty()||!sd.matches("buy|sell")||!ps.matches("long|short")||!tp.matches("market|limit")||
                    !mm.matches("isolated|cross")||!pm.matches("one-way|hedge")||clientId.length()<3){toast("Revisa contrato, lado, posición, tipo, margen, modo e ID.");return;}
                double amount,levValue,priceValue=0,tpValue=0,slValue=0;
                try{amount=Double.parseDouble(q);levValue=Double.parseDouble(lev);if(!(amount>0)||!(levValue>=1)||levValue!=Math.floor(levValue))throw new Exception();
                    if("limit".equals(tp)){priceValue=Double.parseDouble(pr);if(!(priceValue>0))throw new Exception();}
                    if(!tpp.isEmpty()){tpValue=Double.parseDouble(tpp);if(!(tpValue>0))throw new Exception();}
                    if(!sll.isEmpty()){slValue=Double.parseDouble(sll);if(!(slValue>0))throw new Exception();}
                }catch(Exception ex){toast("Cantidad, leverage, precio, TP o SL no válidos.");return;}
                if(reduceOnly.isChecked()&&!((ps.equals("long")&&sd.equals("sell"))||(ps.equals("short")&&sd.equals("buy")))){toast("Reduce-only debe usar el lado contrario a la posición.");return;}
                final double finalPrice=priceValue,finalTp=tpValue,finalSl=slValue,finalLev=levValue,finalAmount=amount;
                new android.app.AlertDialog.Builder(this).setTitle("CONFIRMACIÓN FINAL · CONTRATO REAL")
                    .setMessage((reduceOnly.isChecked()?"REDUCIR / CERRAR ":"ABRIR ")+ps.toUpperCase()+" · "+sd.toUpperCase()+" "+finalAmount+" "+sym+
                        "\n"+tp.toUpperCase()+(tp.equals("limit")?" @ "+finalPrice:" MARKET")+" · "+mm.toUpperCase()+" · "+pm+" · "+finalLev+"x"+
                        (finalTp>0?"\nTP: "+finalTp:"")+(finalSl>0?"\nSL: "+finalSl:"")+
                        "\n\nEl apalancamiento amplifica pérdidas y puede provocar liquidación. La orden se enviará al exchange real.")
                    .setNegativeButton("NO ENVIAR",null).setPositiveButton("ENVIAR ORDEN REAL",(dd,ww)->{
                        JSONObject body=new JSONObject();try{
                            body.put("symbol",sym);body.put("side",sd);body.put("positionSide",ps);body.put("type",tp);
                            body.put("quantity",finalAmount);if(tp.equals("limit"))body.put("price",finalPrice);
                            body.put("leverage",(int)finalLev);body.put("marginMode",mm);body.put("positionMode",pm);
                            body.put("reduceOnly",reduceOnly.isChecked());if(finalTp>0)body.put("takeProfit",finalTp);if(finalSl>0)body.put("stopLoss",finalSl);
                            body.put("contractType","perpetual");body.put("clientOrderId",clientId);body.put("confirmLive",true);
                        }catch(Exception ignored){}
                        apiAsync("POST","/cex/connections/"+id+"/contracts/orders",body,obj->renderOrderResult(id,exchange,obj));
                    }).show();
            }).show();
    }

    private void renderOrderResult(String connectionId,String exchange,JSONObject response) {
        content.addView(text("Resultado de la orden · "+exchange.toUpperCase(),20,accent,true));
        JSONObject data=response.optJSONObject("data");
        if(data==null)data=response;
        card("Estado de transmisión",response.optBoolean("live",false)?"Orden enviada al exchange real":"Respuesta recibida");
        card("ID de orden",data.optString("orderId",data.optString("id","No disponible")));
        card("Par",data.optString("symbol","No disponible"));
        card("Operación",formatValue(data.optString("side","No disponible"))+" · "+formatValue(data.optString("type","No disponible")));
        card("Cantidad",data.optString("quantity",data.optString("origQty","No disponible")));
        card("Precio",data.optString("price","Mercado / no reportado"));
        card("Estado en exchange",data.optString("status","Aceptación reportada; consultar órdenes abiertas/historial para estado final"));
        card("ID de cliente",data.optString("clientOrderId","No disponible"));
        button("CONSULTAR ÓRDENES ABIERTAS",()->apiAsync("GET","/cex/connections/"+connectionId+"/orders",null,obj->renderJson("Órdenes abiertas · "+exchange,obj)));
        button("CONSULTAR HISTORIAL",()->apiAsync("GET","/cex/connections/"+connectionId+"/history",null,obj->renderJson("Historial · "+exchange,obj)));
    }

    private void fetchCex(String id,String method,String exchange) {
        if("mexc".equalsIgnoreCase(exchange) && ("orders".equals(method)||"history".equals(method))) {
            EditText symbolField=field("Símbolo obligatorio, por ejemplo BTCUSDT");
            new android.app.AlertDialog.Builder(this).setTitle("Par de MEXC").setView(symbolField)
                .setNegativeButton("Cancelar",null).setPositiveButton("Consultar",(d,w)->{
                    String symbol=symbolField.getText().toString().trim().toUpperCase();
                    if(!symbol.matches("[A-Z0-9_]{3,30}")){toast("Símbolo no válido.");return;}
                    apiAsync("GET","/cex/connections/"+id+"/"+method+"?symbol="+symbol,null,
                        obj->renderJson("MEXC · "+(method.equals("orders")?"Órdenes":method.equals("history")?"Historial":"Consulta"),obj));
                }).show();
            return;
        }
        apiAsync("GET","/cex/connections/"+id+"/"+method,null,obj->renderJson(exchange.toUpperCase()+" · "+(method.equals("balances")?"Saldos":method.equals("prices")?"Precios del mercado":method.equals("positions")?"Posiciones abiertas":method.equals("orders")?"Órdenes pendientes":method.equals("history")?"Historial de operaciones":method),obj));
    }


    /** Local key custody and DEX execution screens. Private keys never leave this device. */
    private void smsPage() {
        content.addView(text("Notificaciones SMS de operaciones",22,white,true));
        content.addView(text("TREVALIQ enviará avisos desde Render mediante Twilio cuando una orden CEX sea aceptada o cuando la app reporte una operación DEX. No significa necesariamente que la orden ya se haya ejecutado por completo.",13,muted,false));
        EditText phone=field("Teléfono en formato internacional, ej. +15551234567");
        CheckBox enabled=new CheckBox(this);enabled.setText("ACTIVAR NOTIFICACIONES SMS");enabled.setTextColor(white);
        CheckBox cex=new CheckBox(this);cex.setText("Avisos de operaciones CEX");cex.setChecked(true);cex.setTextColor(white);
        CheckBox dex=new CheckBox(this);dex.setText("Avisos de operaciones DEX");dex.setChecked(true);dex.setTextColor(white);
        content.addView(phone);content.addView(enabled);content.addView(cex);content.addView(dex);
        apiAsync("GET","/notifications/sms/settings",null,obj->{
            JSONObject cfg=obj.optJSONObject("settings");
            if(cfg!=null){phone.setText(cfg.optString("phone",""));enabled.setChecked(cfg.optBoolean("enabled",false));JSONObject events=cfg.optJSONObject("events");if(events!=null){cex.setChecked(events.optBoolean("cex",true));dex.setChecked(events.optBoolean("dex",true));}}
            card("Proveedor SMS",obj.optBoolean("providerConfigured")?"Twilio está configurado en Render":"Falta configurar las credenciales de Twilio en Render.");
        });
        button("GUARDAR CONFIGURACIÓN SMS",()->{
            String number=phone.getText().toString().trim();
            if(!number.matches("\\+[1-9][0-9]{7,14}")){toast("Usa formato internacional E.164, por ejemplo +15551234567.");return;}
            JSONObject body=new JSONObject();
            try{JSONObject events=new JSONObject();events.put("cex",cex.isChecked());events.put("dex",dex.isChecked());body.put("enabled",enabled.isChecked());body.put("phone",number);body.put("events",events);}catch(Exception ignored){}
            apiAsync("PUT","/notifications/sms/settings",body,obj->toast("Preferencias SMS guardadas. Proveedor configurado: "+(obj.optBoolean("providerConfigured")?"sí":"no")));
        });
        button("ENVIAR SMS DE PRUEBA",()->apiAsync("POST","/notifications/sms/test",new JSONObject(),obj->toast("Solicitud de SMS de prueba aceptada por Twilio.")));
        content.addView(text("Las credenciales del proveedor nunca se guardan en el APK. Se configuran como variables privadas del servicio API en Render.",12,muted,false));
    }

    private void secureTradingKeysPage() {
        content.addView(text("Trading DEX · elige dónde operar",23,white,true));
        content.addView(text("Selecciona primero el protocolo DEX y el entorno. La clave de firma se cifra localmente con Android Keystore y no se envía a Render. Hyperliquid usa una API Wallet/Agent autorizada; SoDEX firma las operaciones localmente. Revisa siempre la red y confirma cada operación.",13,muted,false));
        Spinner provider = spinner(new String[]{"Hyperliquid · Perpetuos · RED REAL","Hyperliquid · Perpetuos · RED DE PRUEBA","SoDEX · Compra/venta Spot · RED REAL","SoDEX · Contratos Perpetuos · RED REAL","SoDEX · Compra/venta Spot · RED DE PRUEBA","SoDEX · Contratos Perpetuos · RED DE PRUEBA"});
        provider.setSelection(getSharedPreferences(PREFS,MODE_PRIVATE).getInt("selected_dex_provider",0));
        provider.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener(){public void onItemSelected(android.widget.AdapterView<?> p,View v,int position,long id){getSharedPreferences(PREFS,MODE_PRIVATE).edit().putInt("selected_dex_provider",position).apply();}public void onNothingSelected(android.widget.AdapterView<?> p){}});
        content.addView(text("DEX activo: el protocolo seleccionado arriba será el utilizado por las acciones de esta pantalla.",12,accent,false));
        content.addView(provider);
        EditText privateKey = field("Clave privada EVM (0x + 64 caracteres hex)");
        privateKey.setInputType(129);
        EditText apiKeyName = field("Nombre API Key SoDEX (opcional; vacío = wallet maestra; si lo usas, la clave debe ser la de esa API Key)");
        content.addView(privateKey);
        content.addView(apiKeyName);
        TextView state = text("Estado: no consultado",13,muted,false); content.addView(state);
        button("GUARDAR CLAVE CIFRADA",()->{
            String secret=privateKey.getText().toString().trim();
            if(!secret.matches("(?i)(0x)?[0-9a-f]{64}")){toast("Formato inválido: se requiere clave EVM de 32 bytes.");return;}
            String vaultName="dex_signing_key_"+provider.getSelectedItemPosition();
            try { LocalSecretVault.put(MainActivity.this,vaultName,secret); privateKey.setText(""); state.setText("Estado: clave guardada en Android Keystore"); toast("Clave guardada cifrada localmente."); }
            catch(Exception e){showError(e);}
        });
        button("COMPROBAR ALMACENAMIENTO",()->{
            try {String saved=LocalSecretVault.get(MainActivity.this,"dex_signing_key_"+provider.getSelectedItemPosition()); state.setText(saved==null?"Estado: no existe clave guardada":"Estado: clave cifrada disponible"); toast(saved==null?"No hay clave para este servicio.":"Clave local disponible; no se revela.");}
            catch(Exception e){showError(e);}
        });
        button("VER MERCADOS Y ACTIVOS DISPONIBLES",()->{
            int selected=provider.getSelectedItemPosition();
            if(selected<=1){
                apiAsync("GET","/dex/hyperliquid/markets",null,obj->renderJson("Mercados Hyperliquid",obj));
            }else{
                String product=(selected==2||selected==4)?"spot":"perps";
                boolean testnet=(selected==4||selected==5);
                io.execute(()->{try{JSONObject result=SoDexTradingService.getPublic(product,testnet,"markets/symbols");runOnUiThread(()->renderJson("Mercados SoDEX "+product.toUpperCase(),result));}catch(Exception e){showError(e);}});
            }
        });
        button("VER SALDOS, ÓRDENES Y POSICIONES",()->{
            int selected=provider.getSelectedItemPosition();
            try {
                String saved=LocalSecretVault.get(MainActivity.this,"dex_signing_key_"+selected);
                if(saved==null){toast("Guarda primero la clave privada de esta cuenta.");return;}
                if(selected<=1){
                    String address=HyperliquidOrderService.addressFromPrivateKey(saved);
                    apiAsync("GET","/dex/hyperliquid/account/"+address,null,obj->renderJson("Cuenta Hyperliquid",obj));
                }else{
                    String product=(selected==2||selected==4)?"spot":"perps";
                    boolean testnet=(selected==4||selected==5);
                    String address=SoDexTradingService.addressFromPrivateKey(saved);
                    io.execute(()->{try{
                        JSONObject balances=SoDexTradingService.getPublic(product,testnet,"accounts/"+address+"/balances");
                        JSONObject orders=SoDexTradingService.getPublic(product,testnet,"accounts/"+address+"/orders");
                        JSONObject positions="perps".equals(product)?SoDexTradingService.getPublic(product,testnet,"accounts/"+address+"/positions"):null;
                        runOnUiThread(()->{renderJson("Balances SoDEX "+product.toUpperCase(),balances);renderJson("Órdenes abiertas SoDEX",orders);if(positions!=null)renderJson("Posiciones abiertas SoDEX Perps",positions);});
                    }catch(Exception e){showError(e);}});
                }
            }catch(Exception e){showError(e);}
        });
        button("PREPARAR COMPRA, VENTA O INTERCAMBIO",()->{
            int selected=provider.getSelectedItemPosition();
            if(selected<=1) showHyperliquidOrderDialog(selected);
            else showSoDexOrderDialog(selected,apiKeyName.getText().toString().trim());
        });
        button("CANCELAR UNA ORDEN PENDIENTE",()->{
            int selected=provider.getSelectedItemPosition();
            if(selected<=1) showHyperliquidCancelDialog(selected);
            else showSoDexCancelDialog(selected,apiKeyName.getText().toString().trim());
        });
        button("CONFIGURAR APALANCAMIENTO (SoDEX PERPETUOS)",()->{
            int selected=provider.getSelectedItemPosition();
            if(selected==3||selected==5)showSoDexLeverageDialog(selected,apiKeyName.getText().toString().trim());
            else toast("Selecciona SoDEX Perps Mainnet o Testnet.");
        });
        button("ELIMINAR CLAVE LOCAL",()->new android.app.AlertDialog.Builder(MainActivity.this).setTitle("Eliminar clave").setMessage("Se borrará la clave cifrada de este servicio del dispositivo.").setNegativeButton("Cancelar",null).setPositiveButton("Eliminar",(d,w)->{LocalSecretVault.remove(MainActivity.this,"dex_signing_key_"+provider.getSelectedItemPosition());state.setText("Estado: clave eliminada");toast("Clave local eliminada.");}).show());
        content.addView(text("La orden solo se transmite después de una segunda confirmación. Comprueba siempre mercado, cantidad, precio, red y cuenta. No se realizan órdenes automáticas de prueba con fondos reales.",12,muted,false));
    }

    private void showHyperliquidOrderDialog(int providerIndex) {
        EditText coin=field("Moneda exacta, ej. BTC");
        EditText asset=field("Índice asset (perps: meta.universe; spot: 10000 + spotMeta index)");
        EditText size=field("Cantidad base");
        EditText price=field("Precio límite");
        EditText side=field("Comprar (buy) o vender (sell)"); side.setText("buy");
        Spinner tif=spinner(new String[]{"Gtc · Mantener hasta cancelar","Ioc · Ejecutar ahora lo posible y cancelar resto","Alo · Solo publicar en el libro de órdenes"});
        CheckBox reduceOnly=new CheckBox(this);reduceOnly.setText("Reduce-only (solo reducir posición)");reduceOnly.setTextColor(white);
        LinearLayout form=new LinearLayout(this);form.setOrientation(LinearLayout.VERTICAL);form.addView(coin);form.addView(asset);form.addView(side);form.addView(size);form.addView(price);form.addView(tif);form.addView(reduceOnly);
        boolean testnet=providerIndex==1;
        new android.app.AlertDialog.Builder(this).setTitle("Hyperliquid · "+(testnet?"Testnet":"Mainnet"))
            .setMessage("Solo órdenes límite. El índice del activo debe corresponder al mercado exacto de Hyperliquid.")
            .setView(form).setNegativeButton("Cancelar",null).setPositiveButton("CONTINUAR",(d,w)->{
                String c=coin.getText().toString().trim(), sd=side.getText().toString().trim().toLowerCase(), sz=size.getText().toString().trim(), px=price.getText().toString().trim();
                int ai;try{ai=Integer.parseInt(asset.getText().toString().trim());if(ai<0)throw new Exception();}catch(Exception ex){toast("Índice de activo no válido.");return;}
                if(c.isEmpty()||!sd.matches("buy|sell")||!sz.matches("[0-9]+(\\.[0-9]+)?")||!px.matches("[0-9]+(\\.[0-9]+)?")){toast("Completa moneda, lado, cantidad y precio válidos.");return;}
                String summary=(sd.equals("buy")?"COMPRA ":"VENTA ")+sz+" "+c+" @ "+px+" · "+tif.getSelectedItem()+" · "+(reduceOnly.isChecked()?"reduce-only":"normal");
                new android.app.AlertDialog.Builder(this).setTitle("CONFIRMAR ORDEN HYPERLIQUID").setMessage(summary+"\nRed: "+(testnet?"TESTNET":"MAINNET")+"\nLa orden se enviará al endpoint de trading.")
                    .setNegativeButton("NO ENVIAR",null).setPositiveButton("FIRMAR Y ENVIAR",(dd,ww)->io.execute(()->{
                        try{
                            String key=LocalSecretVault.get(MainActivity.this,"dex_signing_key_"+providerIndex);
                            if(key==null)throw new IllegalStateException("No hay clave guardada para esta red.");
                            JSONObject result=HyperliquidOrderService.submitLimitOrder(testnet,key,c,ai,sd.equals("buy"),sz,px,reduceOnly.isChecked(),tif.getSelectedItem().toString().substring(0,3),System.currentTimeMillis(),true);
                            notifyDexOperation("hyperliquid","perps",testnet?"testnet":"mainnet",sd.equals("buy")?"Comprar":"Vender",c,"Aceptada por Hyperliquid",result.optString("status",""));
                            runOnUiThread(()->renderJson("Respuesta Hyperliquid · "+(testnet?"Testnet":"Mainnet"),result));
                        }catch(Exception ex){showError(ex);}
                    })).show();
            }).show();
    }

    private void showSoDexLeverageDialog(int providerIndex,String apiKeyName) {
        boolean testnet=providerIndex==5;
        EditText account=field("Account ID SoDEX");
        EditText symbol=field("Símbolo, ej. BTC-USD");
        EditText symbolId=field("Symbol ID");
        EditText leverage=field("Apalancamiento entero (máximo según mercado)");
        Spinner margin=spinner(new String[]{"ISOLATED","CROSS"});
        LinearLayout form=new LinearLayout(this);form.setOrientation(LinearLayout.VERTICAL);
        form.addView(account);form.addView(symbol);form.addView(symbolId);form.addView(leverage);form.addView(margin);
        new android.app.AlertDialog.Builder(this).setTitle("SoDEX Perps · Apalancamiento")
            .setMessage("Cambiar margin mode puede ser rechazado si hay órdenes o posiciones abiertas. El exchange valida el máximo permitido.")
            .setView(form).setNegativeButton("Cancelar",null).setPositiveButton("CONTINUAR",(d,w)->{
                long accountId,symbolIdValue;int lev;
                try{accountId=Long.parseLong(account.getText().toString().trim());symbolIdValue=Long.parseLong(symbolId.getText().toString().trim());lev=Integer.parseInt(leverage.getText().toString().trim());if(accountId<=0||symbolIdValue<=0||lev<=0)throw new Exception();}
                catch(Exception ex){toast("Account ID, Symbol ID y leverage deben ser enteros positivos.");return;}
                String sym=symbol.getText().toString().trim();if(sym.isEmpty()){toast("Indica el símbolo del mercado.");return;}
                String mode=margin.getSelectedItemPosition()==0?"ISOLATED":"CROSS";
                new android.app.AlertDialog.Builder(this).setTitle("CONFIRMAR CAMBIO DE RIESGO")
                    .setMessage("Mercado: "+sym+"\nLeverage: "+lev+"x\nMargin mode: "+mode+"\nRed: "+(testnet?"TESTNET":"MAINNET"))
                    .setNegativeButton("No cambiar",null).setPositiveButton("FIRMAR Y CAMBIAR",(dd,ww)->io.execute(()->{
                        try{
                            String key=LocalSecretVault.get(MainActivity.this,"dex_signing_key_"+providerIndex);
                            if(key==null)throw new IllegalStateException("No hay clave guardada para SoDEX Perps.");
                            JSONObject params=new JSONObject();params.put("accountID",accountId);params.put("symbolID",symbolIdValue);
                            params.put("leverage",lev);params.put("marginMode",mode.equals("ISOLATED")?1:2);
                            JSONObject result=SoDexTradingService.submitOrder("perps",testnet,apiKeyName,key,"updateLeverage",params);
                            runOnUiThread(()->renderJson("Cambio de apalancamiento SoDEX",result));
                        }catch(Exception ex){showError(ex);}
                    })).show();
            }).show();
    }

    private void showHyperliquidCancelDialog(int providerIndex) {
        EditText asset=field("Índice del activo Hyperliquid");
        EditText orderId=field("Order ID de la orden abierta");
        LinearLayout form=new LinearLayout(this);form.setOrientation(LinearLayout.VERTICAL);form.addView(asset);form.addView(orderId);
        boolean testnet=providerIndex==1;
        new android.app.AlertDialog.Builder(this).setTitle("Cancelar orden Hyperliquid")
            .setView(form).setNegativeButton("Volver",null).setPositiveButton("CONTINUAR",(d,w)->{
                int ai;long oid;try{ai=Integer.parseInt(asset.getText().toString().trim());oid=Long.parseLong(orderId.getText().toString().trim());if(ai<0||oid<=0)throw new Exception();}catch(Exception ex){toast("Índice u Order ID inválido.");return;}
                new android.app.AlertDialog.Builder(this).setTitle("CONFIRMAR CANCELACIÓN")
                    .setMessage("Se cancelará la orden "+oid+" del activo "+ai+" en "+(testnet?"TESTNET":"MAINNET")+".")
                    .setNegativeButton("No cancelar",null).setPositiveButton("CANCELAR ORDEN",(dd,ww)->io.execute(()->{
                        try{String key=LocalSecretVault.get(MainActivity.this,"dex_signing_key_"+providerIndex);if(key==null)throw new IllegalStateException("No hay clave guardada.");
                            JSONObject result=HyperliquidOrderService.cancelOrder(testnet,key,ai,oid,System.currentTimeMillis(),true);
                            notifyDexOperation("hyperliquid","perps",testnet?"testnet":"mainnet","Cancelar orden",String.valueOf(ai),"Cancelación solicitada",String.valueOf(oid));
                            runOnUiThread(()->renderJson("Cancelación Hyperliquid",result));
                        }catch(Exception ex){showError(ex);}
                    })).show();
            }).show();
    }

    private void showSoDexCancelDialog(int providerIndex,String apiKeyName) {
        boolean spot=(providerIndex==2||providerIndex==4),testnet=(providerIndex==4||providerIndex==5);
        String product=spot?"spot":"perps";
        EditText account=field("Account ID SoDEX");
        EditText symbolId=field("Symbol ID");
        EditText orderId=field("Order ID");
        EditText originalClient=field("Client Order ID original (opcional)");
        LinearLayout form=new LinearLayout(this);form.setOrientation(LinearLayout.VERTICAL);
        form.addView(account);form.addView(symbolId);form.addView(orderId);form.addView(originalClient);
        new android.app.AlertDialog.Builder(this).setTitle("Cancelar orden SoDEX "+product.toUpperCase())
            .setMessage("Identifica la orden por Order ID o Client Order ID original.")
            .setView(form).setNegativeButton("Volver",null).setPositiveButton("CONTINUAR",(d,w)->{
                long accountId,symbolIdValue,oid=0;String orig=originalClient.getText().toString().trim();
                try{accountId=Long.parseLong(account.getText().toString().trim());symbolIdValue=Long.parseLong(symbolId.getText().toString().trim());String raw=orderId.getText().toString().trim();if(!raw.isEmpty())oid=Long.parseLong(raw);if(accountId<=0||symbolIdValue<=0||(oid<=0&&orig.isEmpty())||(!orig.isEmpty()&&!orig.matches("[A-Za-z0-9_-]{1,36}"))||(oid>0&&!orig.isEmpty()))throw new Exception();}
                catch(Exception ex){toast("Account ID, Symbol ID y Order ID o Client ID deben ser válidos; usa solo uno para identificar la orden.");return;}
                final long order=oid;
                new android.app.AlertDialog.Builder(this).setTitle("CONFIRMAR CANCELACIÓN SoDEX")
                    .setMessage("Red: "+(testnet?"TESTNET":"MAINNET")+"\nProducto: "+product.toUpperCase()+"\nSímbolo ID: "+symbolIdValue+"\nOrden: "+(order>0?String.valueOf(order):orig))
                    .setNegativeButton("No cancelar",null).setPositiveButton("FIRMAR CANCELACIÓN",(dd,ww)->io.execute(()->{
                        try{
                            String key=LocalSecretVault.get(MainActivity.this,"dex_signing_key_"+providerIndex);if(key==null)throw new IllegalStateException("No hay clave guardada.");
                            JSONObject item=new JSONObject();
                            if(spot){item.put("symbolID",symbolIdValue);item.put("clOrdID","cx-"+System.currentTimeMillis());if(order>0)item.put("orderID",order);else item.put("origClOrdID",orig);}
                            else{item.put("symbolID",symbolIdValue);if(order>0)item.put("orderID",order);else item.put("clOrdID",orig);}
                            JSONArray cancels=new JSONArray();cancels.put(item);
                            JSONObject params=new JSONObject();params.put("accountID",accountId);params.put("cancels",cancels);
                            JSONObject result=SoDexTradingService.submitOrder(product,testnet,apiKeyName,key,"cancelOrder",params);
                            notifyDexOperation("sodex",product,testnet?"testnet":"mainnet","Cancelar orden",String.valueOf(symbolIdValue),"Cancelación solicitada",order>0?String.valueOf(order):orig);
                            runOnUiThread(()->renderJson("Cancelación SoDEX",result));
                        }catch(Exception ex){showError(ex);}
                    })).show();
            }).show();
    }

    private void showSoDexOrderDialog(int providerIndex,String apiKeyName) {
        boolean spot=(providerIndex==2||providerIndex==4);
        boolean testnet=(providerIndex==4||providerIndex==5);
        String product=spot?"spot":"perps";
        EditText account=field("Account ID SoDEX");
        EditText symbol=field(spot?"Símbolo, ej. vBTC_vUSDC":"Símbolo, ej. BTC-USD");
        EditText symbolId=field("Symbol ID numérico (consultar markets/symbols)");
        EditText side=field("Lado: buy o sell");side.setText("buy");
        EditText type=field("Tipo: market o limit");type.setText("market");
        EditText quantity=field("Cantidad base");
        EditText price=field("Precio límite (solo limit)");
        EditText client=field("ID cliente único");client.setText("tv-"+System.currentTimeMillis());
        CheckBox reduce=new CheckBox(this);reduce.setText("Reduce-only (solo Perps)");reduce.setTextColor(white);reduce.setVisibility(spot?View.GONE:View.VISIBLE);
        LinearLayout form=new LinearLayout(this);form.setOrientation(LinearLayout.VERTICAL);
        form.addView(account);form.addView(symbol);form.addView(symbolId);form.addView(side);form.addView(type);form.addView(quantity);form.addView(price);form.addView(client);form.addView(reduce);
        new android.app.AlertDialog.Builder(this).setTitle("SoDEX "+product.toUpperCase()+" · "+(testnet?"Testnet":"Mainnet"))
            .setMessage("Usa los IDs y filtros del mercado publicados por SoDEX. No se habilitan transferencias ni retiros.")
            .setView(form).setNegativeButton("Cancelar",null).setPositiveButton("CONTINUAR",(d,w)->{
                String acc=account.getText().toString().trim(),sym=symbol.getText().toString().trim(),sd=side.getText().toString().trim().toLowerCase();
                String tp=type.getText().toString().trim().toLowerCase(),qty=quantity.getText().toString().trim(),px=price.getText().toString().trim(),cl=client.getText().toString().trim();
                long accountId,symbolIdValue;try{accountId=Long.parseLong(acc);symbolIdValue=Long.parseLong(symbolId.getText().toString().trim());if(accountId<=0||symbolIdValue<=0)throw new Exception();}catch(Exception ex){toast("Account ID y Symbol ID deben ser enteros positivos.");return;}
                if(sym.isEmpty()||!sd.matches("buy|sell")||!tp.matches("market|limit")||!qty.matches("[0-9]+(\\.[0-9]+)?")||!cl.matches("[A-Za-z0-9_-]{1,36}")){toast("Revisa símbolo, lado, tipo, cantidad e ID cliente.");return;}
                if("limit".equals(tp)&&!px.matches("[0-9]+(\\.[0-9]+)?")){toast("El precio límite debe ser positivo.");return;}
                String summary=product.toUpperCase()+" "+sd.toUpperCase()+" "+qty+" "+sym+" · "+tp.toUpperCase()+(tp.equals("limit")?" @ "+px:" IOC")+" · "+(reduce.isChecked()?"reduce-only":"normal");
                new android.app.AlertDialog.Builder(this).setTitle("CONFIRMACIÓN FINAL · SoDEX").setMessage(summary+"\nRed: "+(testnet?"TESTNET":"MAINNET")+"\nAccount ID: "+accountId+"\nLa solicitud se firmará localmente y se enviará a SoDEX.")
                    .setNegativeButton("NO ENVIAR",null).setPositiveButton("FIRMAR Y ENVIAR",(dd,ww)->io.execute(()->{
                        try{
                            String key=LocalSecretVault.get(MainActivity.this,"dex_signing_key_"+providerIndex);
                            if(key==null)throw new IllegalStateException("No hay clave guardada para este servicio.");
                            JSONObject item=new JSONObject();
                            if(spot){
                                item.put("symbolID",symbolIdValue);
                                item.put("clOrdID",cl);
                                item.put("side",sd.equals("buy")?1:2);
                                item.put("type",tp.equals("market")?2:1);
                                item.put("timeInForce",tp.equals("market")?3:1);
                                if(tp.equals("limit"))item.put("price",px);
                                item.put("quantity",qty);
                            }else{
                                item.put("clOrdID",cl);
                                item.put("modifier",1);
                                item.put("side",sd.equals("buy")?1:2);
                                item.put("type",tp.equals("market")?2:1);
                                item.put("timeInForce",tp.equals("market")?3:1);
                                if(tp.equals("limit"))item.put("price",px);
                                item.put("quantity",qty);
                                item.put("reduceOnly",reduce.isChecked());
                                item.put("positionSide",1);
                            }
                            JSONObject params=new JSONObject();
                            params.put("accountID",accountId);
                            if(!spot)params.put("symbolID",symbolIdValue);
                            JSONArray orders=new JSONArray();orders.put(item);params.put("orders",orders);
                            JSONObject result=SoDexTradingService.submitOrder(product,testnet,apiKeyName,key,"newOrder",params);
                            notifyDexOperation("sodex",product,testnet?"testnet":"mainnet",sd.equals("buy")?"Comprar":"Vender",sym,"Solicitud aceptada por SoDEX",cl);
                            runOnUiThread(()->renderJson("Respuesta SoDEX "+product.toUpperCase(),result));
                        }catch(Exception ex){showError(ex);}
                    })).show();
            }).show();
    }

    private void dexPage() {
        content.addView(text("DEX · selecciona el protocolo donde vas a operar",23,white,true));
        content.addView(text("Hyperliquid: contratos perpetuos. SoDEX: compra/venta Spot y contratos perpetuos. Elige aquí el protocolo y entorno que quieres usar. La sección de wallets solo supervisa direcciones públicas.",14,muted,false));
        Spinner activeDex=spinner(new String[]{"Hyperliquid · Perpetuos · RED REAL","Hyperliquid · Perpetuos · RED DE PRUEBA","SoDEX · Compra/venta Spot · RED REAL","SoDEX · Contratos Perpetuos · RED REAL","SoDEX · Compra/venta Spot · RED DE PRUEBA","SoDEX · Contratos Perpetuos · RED DE PRUEBA"});
        activeDex.setSelection(getSharedPreferences(PREFS,MODE_PRIVATE).getInt("selected_dex_provider",0));
        content.addView(text("DEX ACTIVO",13,accent,true));content.addView(activeDex);
        button("GUARDAR DEX ACTIVO Y ABRIR OPERACIONES",()->{getSharedPreferences(PREFS,MODE_PRIVATE).edit().putInt("selected_dex_provider",activeDex.getSelectedItemPosition()).apply();home("Trading seguro");});
        content.addView(text("En perpetuos: LONG gana si el precio sube; SHORT gana si baja. Apalancamiento amplifica ganancias y pérdidas. Mainnet usa fondos reales; Testnet es una red de pruebas.",13,muted,false));
        content.addView(text("Registra solo direcciones públicas. Nunca pegues claves privadas ni frases semilla.",13,muted,false));
        chainSpinner=spinner(new String[]{"ethereum","bsc","arbitrum","base","optimism","polygon","avalanche","zksync","linea","solana"});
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

        content.addView(text("Hyperliquid · mercados perpetuos",18,accent,true));
        content.addView(text("Consulta pública de mercados y consulta de cuenta mediante dirección pública. No se requiere clave privada.",13,muted,false));
        EditText hyperliquidAddress=field("Dirección pública EVM de Hyperliquid (0x...)");
        content.addView(hyperliquidAddress);
        button("VER MERCADOS HYPERLIQUID",()->apiAsync("GET","/dex/hyperliquid/markets",null,
            obj->renderJson("Mercados Hyperliquid",obj)));
        button("CONSULTAR CUENTA Y POSICIONES",()->{
            String address=hyperliquidAddress.getText().toString().trim();
            if(!address.matches("0x[0-9a-fA-F]{40}")){toast("Introduce una dirección pública EVM válida.");return;}
            apiAsync("GET","/dex/hyperliquid/account/"+address,null,
                obj->renderJson("Cuenta Hyperliquid",obj));
        });
        button("CONSULTAR FILLS / HISTORIAL",()->{
            String address=hyperliquidAddress.getText().toString().trim();
            if(!address.matches("0x[0-9a-fA-F]{40}")){toast("Introduce una dirección pública EVM válida.");return;}
            apiAsync("GET","/dex/hyperliquid/fills/"+address,null,
                obj->renderJson("Historial Hyperliquid",obj));
        });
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

    private void notifyDexOperation(String exchange,String product,String network,String action,String symbol,String status,String reference) {
        try {
            JSONObject body=new JSONObject();
            body.put("exchange",exchange);body.put("product",product);body.put("network",network);
            body.put("action",action);body.put("symbol",symbol);body.put("status",status);
            if(reference!=null&&!reference.isEmpty())body.put("reference",reference);
            request("POST","/notifications/sms/operation",body,true);
        } catch(Exception ignored) { }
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
    private void renderJson(String title,JSONObject obj) {
        content.addView(text(title,18,accent,true));
        if(obj==null||obj.length()==0){card("Sin datos","La respuesta llegó vacía.");return;}
        addJsonFields(obj,0);
    }
    private void addJsonFields(JSONObject obj,int depth) {
        if(obj==null||depth>4)return;
        java.util.Iterator<String> keys=obj.keys();
        while(keys.hasNext()){
            String key=keys.next();Object value=obj.opt(key);String label=humanLabel(key);
            // Parse JSON serialized in string fields, common in some API responses.
            if(value instanceof String){
                String raw=((String)value).trim();
                if(raw.startsWith("{")||raw.startsWith("[")){
                    try { value=raw.startsWith("[")?new JSONArray(raw):new JSONObject(raw); }
                    catch(Exception ignored) { }
                }
            }
            if(value instanceof JSONObject && ((JSONObject)value).length()>0){
                content.addView(text(label,15,white,true));addJsonFields((JSONObject)value,depth+1);
            }else if(value instanceof JSONArray){
                JSONArray arr=(JSONArray)value;content.addView(text(label+" · "+arr.length(),15,white,true));
                if(arr.length()==0)content.addView(text("Sin elementos",13,muted,false));
                for(int i=0;i<arr.length();i++){
                    Object item=arr.opt(i);
                    if(item instanceof JSONObject){
                        LinearLayout box=new LinearLayout(this);box.setOrientation(LinearLayout.VERTICAL);box.setPadding(dp(12),dp(10),dp(12),dp(10));box.setBackgroundColor(panel);
                        JSONObject row=(JSONObject)item;java.util.Iterator<String> fields=row.keys();
                        while(fields.hasNext()){String k=fields.next();TextView line=text(humanLabel(k)+": "+formatValue(row.opt(k)),13,white,false);line.setPadding(0,dp(3),0,dp(3));box.addView(line);}
                        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.bottomMargin=dp(8);content.addView(box,lp);
                    }else card("Elemento "+(i+1),formatValue(item));
                }
            }else card(label,formatValue(value));
        }
    }
    private String formatValue(Object value){
        if(value==null||value==JSONObject.NULL)return "No disponible";
        if(value instanceof JSONObject){JSONObject o=(JSONObject)value;StringBuilder s=new StringBuilder();java.util.Iterator<String>it=o.keys();while(it.hasNext()){String k=it.next();if(s.length()>0)s.append(" · ");s.append(humanLabel(k)).append(": ").append(formatValue(o.opt(k)));}return s.length()==0?"Sin datos":s.toString();}
        if(value instanceof JSONArray){JSONArray a=(JSONArray)value;StringBuilder s=new StringBuilder();for(int i=0;i<a.length();i++){if(s.length()>0)s.append("\\n");s.append("• ").append(formatValue(a.opt(i)));}return s.length()==0?"Sin elementos":s.toString();}
        if(value instanceof Boolean)return ((Boolean)value)?"Sí":"No";
        String raw=String.valueOf(value);if(raw.equalsIgnoreCase("connected"))return "Conectado";
        if(raw.equalsIgnoreCase("active")||raw.equalsIgnoreCase("open"))return "Abierto / activo";
        if(raw.equalsIgnoreCase("error")||raw.equalsIgnoreCase("rejected"))return "Error / rechazado";
        if(raw.equalsIgnoreCase("buy"))return "Comprar";
        if(raw.equalsIgnoreCase("sell"))return "Vender";
        if(raw.equalsIgnoreCase("market"))return "A mercado: se ejecuta al precio disponible";
        if(raw.equalsIgnoreCase("limit"))return "Limitada: se ejecuta al precio indicado o mejor";
        if(raw.equalsIgnoreCase("long"))return "LONG: posición que gana si el precio sube";
        if(raw.equalsIgnoreCase("short"))return "SHORT: posición que gana si el precio baja";
        if(raw.equalsIgnoreCase("isolated"))return "Margen aislado: separado para esta posición";
        if(raw.equalsIgnoreCase("cross"))return "Margen cruzado: comparte saldo disponible";
        if(raw.equalsIgnoreCase("one-way"))return "Modo unidireccional: una dirección neta";
        if(raw.equalsIgnoreCase("hedge"))return "Modo cobertura: LONG y SHORT simultáneos";
        if(raw.equalsIgnoreCase("filled"))return "Ejecutada completamente";
        if(raw.equalsIgnoreCase("partially_filled"))return "Ejecutada parcialmente";
        if(raw.equalsIgnoreCase("cancelled")||raw.equalsIgnoreCase("canceled"))return "Cancelada";
        if(raw.equalsIgnoreCase("pending")||raw.equalsIgnoreCase("new"))return "Pendiente";
        if(raw.equalsIgnoreCase("spot"))return "Spot: compra/venta directa del activo";
        if(raw.equalsIgnoreCase("perpetual")||raw.equalsIgnoreCase("perps"))return "Perpetuo: contrato sin vencimiento";
        return raw;
    }
    private String humanLabel(String key){
        java.util.Map<String,String> labels=new java.util.HashMap<>();
        labels.put("pnl","Ganancia o pérdida (PnL)");
        labels.put("unrealizedPnl","Ganancia/pérdida aún no cerrada (PnL no realizado)");
        labels.put("realizedPnl","Ganancia/pérdida ya cerrada (PnL realizado)");
        labels.put("avgPrice","Precio promedio de ejecución");
        labels.put("executedQty","Cantidad ejecutada");
        labels.put("origQty","Cantidad solicitada");
        labels.put("reduceOnly","Solo reducir o cerrar posición");
        labels.put("positionSide","Dirección de la posición");
        labels.put("positionMode","Modo de posiciones");
        labels.put("marginMode","Tipo de margen");
        labels.put("liqPrice","Precio estimado de liquidación");
        labels.put("takeProfit","Objetivo de ganancia (Take Profit)");
        labels.put("stopLoss","Límite de pérdida (Stop Loss)");
        labels.put("fundingRate","Tasa de financiación entre posiciones");
        labels.put("openInterest","Contratos que siguen abiertos");
        labels.put("txHash","Identificador de transacción en blockchain");
        labels.put("chainId","Identificador de la red blockchain");
        labels.put("gasLimit","Límite estimado de comisión de red (gas)");
        labels.put("symbolID","Identificador interno del mercado");
        labels.put("accountID","Identificador de cuenta");
        if(labels.containsKey(key))return labels.get(key);
        labels.put("id","Identificador");labels.put("status","Estado");labels.put("exchange","Exchange");labels.put("symbol","Par");labels.put("side","Lado");labels.put("type","Tipo");labels.put("price","Precio");labels.put("quantity","Cantidad");labels.put("amount","Importe");labels.put("balance","Balance");labels.put("available","Disponible");labels.put("locked","Bloqueado");labels.put("total","Total");labels.put("timestamp","Fecha/hora");labels.put("time","Hora");labels.put("orderId","ID de orden");labels.put("clientOrderId","ID cliente");labels.put("message","Mensaje");labels.put("error","Error");labels.put("success","Correcto");labels.put("data","Datos");labels.put("permissions","Permisos");labels.put("canTrade","Puede operar");labels.put("canWithdraw","Puede retirar");labels.put("canTransfer","Puede transferir");labels.put("network","Red");labels.put("chain","Blockchain");labels.put("address","Dirección");labels.put("label","Etiqueta");labels.put("position","Posición");labels.put("entryPrice","Precio de entrada");labels.put("markPrice","Precio de marca");labels.put("unrealizedPnl","PnL no realizado");labels.put("pnl","PnL");labels.put("size","Tamaño");labels.put("leverage","Apalancamiento");labels.put("fundingRate","Tasa funding");labels.put("liquidationPrice","Precio de liquidación");labels.put("equity","Equity");labels.put("margin","Margen");labels.put("volume","Volumen");labels.put("openInterest","Interés abierto");labels.put("fee","Comisión");labels.put("createdAt","Creado");labels.put("updatedAt","Actualizado");
        if(labels.containsKey(key))return labels.get(key);String k=key.replace("_"," ").replace("-"," ").trim();if(k.isEmpty())return key;return Character.toUpperCase(k.charAt(0))+k.substring(1);
    }
    private void card(String title,String description) {
        LinearLayout box=new LinearLayout(this);box.setOrientation(LinearLayout.VERTICAL);box.setPadding(dp(15),dp(13),dp(15),dp(13));box.setBackgroundColor(panel);
        box.addView(text(title,16,white,true));TextView d=text(description,12,muted,false);d.setPadding(0,dp(6),0,0);box.addView(d);
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.bottomMargin=dp(10);content.addView(box,p);
    }
    private void card(String title,String description,String destination) {card(title,description);button("ABRIR "+destination,()->home(destination));}
    private EditText field(String hint) {EditText e=new EditText(this);e.setSingleLine(true);e.setHint(hint);e.setHintTextColor(muted);e.setTextColor(white);e.setPadding(dp(12),dp(7),dp(12),dp(7));return e;}
    private Spinner spinner(String[] values) {Spinner s=new Spinner(this);ArrayAdapter<String>a=new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,values);s.setAdapter(a);return s;}
    private void button(String label,Runnable action) {Button b=new Button(this);b.setText(label);b.setTextColor(bg);b.setBackgroundTintList(android.content.res.ColorStateList.valueOf(accent));b.setOnClickListener(v->action.run());LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.bottomMargin=dp(9);content.addView(b,p);}
    private void navItem(LinearLayout nav,String label) {TextView t=text(label,12,white,true);t.setGravity(Gravity.CENTER);t.setOnClickListener(v->{if("Salir".equals(label)){token="";getSharedPreferences(PREFS,MODE_PRIVATE).edit().clear().apply();authPage();}else home("Trading".equals(label)?"Trading seguro":label);});nav.addView(t,new LinearLayout.LayoutParams(0,-1,1));}
    private TextView text(String value,int size,int color,boolean bold) {TextView t=new TextView(this);t.setText(value);t.setTextSize(size);t.setTextColor(color);if(bold)t.setTypeface(Typeface.DEFAULT,Typeface.BOLD);return t;}
    private int dp(int n){return (int)(n*getResources().getDisplayMetrics().density+0.5f);}
    private void toast(String s){Toast.makeText(this,s,Toast.LENGTH_LONG).show();}
    private interface OnResult {void done(JSONObject obj);}
    @Override protected void onDestroy(){super.onDestroy();io.shutdown();}
    @Override public void onBackPressed(){if(!token.isEmpty()&&!"Inicio".equals(screen))home("Inicio");else super.onBackPressed();}
}
