package com.yemg.trevaliq;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

public class MainActivity extends Activity {

    private final int bg = Color.rgb(7, 17, 31);
    private final int panel = Color.rgb(16, 31, 49);
    private final int accent = Color.rgb(0, 214, 160);
    private final int white = Color.WHITE;
    private final int muted = Color.rgb(151, 169, 190);

    private LinearLayout root;
    private LinearLayout content;
    private String currentScreen = "Inicio";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(bg);
        getWindow().setNavigationBarColor(bg);
        showScreen("Inicio");
    }

    private void showScreen(String screen) {
        currentScreen = screen;

        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(bg);

        LinearLayout header = new LinearLayout(this);
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setPadding(dp(18), dp(14), dp(18), dp(14));

        TextView back = text("‹", 32, accent, true);
        back.setGravity(Gravity.CENTER);
        back.setOnClickListener(v -> showScreen("Inicio"));
        header.addView(back, new LinearLayout.LayoutParams(dp(42), dp(48)));

        TextView title = text("TREVALIQ", 20, white, true);
        title.setPadding(dp(12), 0, 0, 0);
        header.addView(title);

        root.addView(header);

        ScrollView scroll = new ScrollView(this);
        content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setPadding(dp(20), dp(12), dp(20), dp(24));
        scroll.addView(content);

        root.addView(scroll, new LinearLayout.LayoutParams(
            -1, 0, 1
        ));

        buildPage(screen);
        buildNavigation();

        setContentView(root);
    }

    private void buildPage(String screen) {
        if ("Inicio".equals(screen)) {
            dashboard();
        } else if ("Mercados".equals(screen)) {
            markets();
        } else if ("CEX".equals(screen)) {
            cex();
        } else if ("DEX".equals(screen)) {
            dex();
        } else if ("Riesgo".equals(screen)) {
            risk();
        } else if ("Alertas".equals(screen)) {
            alerts();
        } else if ("Historial".equals(screen)) {
            history();
        } else if ("Carteras".equals(screen)) {
            wallets();
        } else if ("Configuración".equals(screen)) {
            settings();
        } else {
            dashboard();
        }
    }

    private void dashboard() {
        content.addView(text("Tu mercado. Tu estrategia.", 25, white, true));
        content.addView(text("Tu control.", 25, white, true));

        TextView intro = text(
            "Centro de operaciones para observar mercados, " +
            "organizar estrategias y controlar el riesgo.",
            14, muted, false
        );
        intro.setPadding(0, dp(12), 0, dp(20));
        content.addView(intro);

        addCard(content, "ESTADO DE LA PLATAFORMA",
            "Modo demostración. Todavía no hay exchanges conectados.", null);

        content.addView(section("CENTRO DE OPERACIONES"));

        addCard(content, "Mercados",
            "Consultar mercados y fuentes de precios.", "Mercados");
        addCard(content, "CEX",
            "Conexiones con exchanges centralizados.", "CEX");
        addCard(content, "DEX",
            "Redes descentralizadas y seguimiento.", "DEX");
        addCard(content, "Gestión de riesgo",
            "Límites, exposición y control de operaciones.", "Riesgo");
        addCard(content, "Alertas",
            "Consultar y administrar alertas.", "Alertas");
        addCard(content, "Historial",
            "Actividad y eventos de la plataforma.", "Historial");
        addCard(content, "Carteras",
            "Consultar carteras y direcciones.", "Carteras");
        addCard(content, "Configuración",
            "Preferencias y opciones de la aplicación.", "Configuración");

        footer();
    }

    private void markets() {
        pageTitle("Mercados", "Panel de seguimiento de mercados.");
        addCard(content, "Mercado centralizado (CEX)",
            "Prepara el acceso a Binance, Bybit, OKX y KuCoin.", "CEX");
        addCard(content, "Mercado descentralizado (DEX)",
            "Seguimiento de redes EVM y Solana.", "DEX");
        addCard(content, "Datos de mercado",
            "Las cotizaciones reales estarán disponibles al conectar las fuentes de datos.", null);
    }

    private void cex() {
        pageTitle("CEX", "Exchanges centralizados.");
        addCard(content, "Binance", "Adaptador preparado. Conexión pendiente.", null);
        addCard(content, "Bybit", "Adaptador preparado. Conexión pendiente.", null);
        addCard(content, "KuCoin", "Adaptador preparado. Conexión pendiente.", null);
        addCard(content, "OKX", "Adaptador preparado. Conexión pendiente.", null);
        addCard(content, "Seguridad",
            "Las claves API deben almacenarse cifradas y nunca mostrarse en pantalla.", null);
    }

    private void dex() {
        pageTitle("DEX", "Seguimiento descentralizado.");
        addCard(content, "Redes EVM",
            "Preparado para redes compatibles con EVM.", null);
        addCard(content, "Solana",
            "Adaptador de seguimiento preparado.", null);
        addCard(content, "Precios y actividad",
            "La consulta de datos reales requiere conectar RPC y fuentes de precios.", null);
    }

    private void risk() {
        pageTitle("Gestión de riesgo", "Control de exposición y disciplina.");
        addCard(content, "Límites de riesgo",
            "Configuración de límites por operación y por cuenta pendiente.", null);
        addCard(content, "Exposición",
            "Resumen de exposición disponible al conectar las cuentas.", null);
        addCard(content, "Protección",
            "No se ejecutarán operaciones automáticamente en esta versión.", null);
    }

    private void alerts() {
        pageTitle("Alertas", "Centro de notificaciones.");
        addCard(content, "Alertas configurables",
            "La pantalla está conectada. La creación y persistencia de alertas requiere integrar el backend.", null);
        addCard(content, "Estado",
            "Todavía no hay alertas cargadas.", null);
    }

    private void history() {
        pageTitle("Historial", "Registro de actividad.");
        addCard(content, "Actividad reciente",
            "Los eventos aparecerán aquí cuando se conecte el servicio de historial.", null);
        addCard(content, "Operaciones",
            "No hay operaciones reales cargadas en modo demostración.", null);
    }

    private void wallets() {
        pageTitle("Carteras", "Cuentas y direcciones.");
        addCard(content, "Carteras registradas",
            "La consulta de carteras requiere conexión con el backend.", null);
        addCard(content, "Seguridad",
            "No compartas frases semilla ni claves privadas.", null);
    }

    private void settings() {
        pageTitle("Configuración", "Preferencias de TREVALIQ.");
        addCard(content, "Cuenta",
            "Gestión de usuario pendiente de conectar.", null);
        addCard(content, "Dispositivos",
            "Administración de dispositivos pendiente de conectar.", null);
        addCard(content, "Seguridad",
            "La protección de credenciales debe mantenerse activa.", null);
        addCard(content, "TREVALIQ by YEMG",
            "Tu mercado. Tu estrategia. Tu control.", null);
    }

    private void pageTitle(String title, String subtitle) {
        content.addView(text(title, 25, white, true));
        TextView detail = text(subtitle, 14, muted, false);
        detail.setPadding(0, dp(8), 0, dp(20));
        content.addView(detail);
    }

    private void addCard(LinearLayout parent, String title,
                         String description, String destination) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(17), dp(16), dp(17), dp(16));
        box.setBackgroundColor(panel);

        TextView heading = text(title, 17, white, true);
        box.addView(heading);

        TextView detail = text(description, 13, muted, false);
        detail.setPadding(0, dp(7), 0, 0);
        box.addView(detail);

        if (destination != null) {
            TextView action = text("ABRIR  ›", 12, accent, true);
            action.setPadding(0, dp(12), 0, 0);
            box.addView(action);

            box.setClickable(true);
            box.setFocusable(true);
            box.setOnClickListener(v -> showScreen(destination));
        }

        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
            -1, -2
        );
        params.bottomMargin = dp(12);
        parent.addView(box, params);
    }

    private void buildNavigation() {
        LinearLayout nav = new LinearLayout(this);
        nav.setGravity(Gravity.CENTER);
        nav.setBackgroundColor(panel);
        nav.setPadding(dp(4), dp(8), dp(4), dp(8));

        addNavItem(nav, "Inicio", "Inicio");
        addNavItem(nav, "Mercados", "Mercados");
        addNavItem(nav, "Alertas", "Alertas");
        addNavItem(nav, "Más", "Configuración");

        root.addView(nav, new LinearLayout.LayoutParams(-1, dp(62)));
    }

    private void addNavItem(LinearLayout nav, String label, String destination) {
        TextView item = text(label, 12,
            currentScreen.equals(destination) ? accent : muted, true);
        item.setGravity(Gravity.CENTER);
        item.setPadding(dp(4), dp(8), dp(4), dp(8));
        item.setOnClickListener(v -> showScreen(destination));

        nav.addView(item, new LinearLayout.LayoutParams(0, -1, 1));
    }

    private TextView section(String value) {
        TextView view = text(value, 12, accent, true);
        view.setPadding(0, dp(22), 0, dp(12));
        return view;
    }

    private void footer() {
        TextView view = text(
            "TREVALIQ by YEMG\nTu mercado. Tu estrategia. Tu control.",
            12, muted, false
        );
        view.setGravity(Gravity.CENTER);
        view.setPadding(0, dp(22), 0, dp(12));
        content.addView(view);
    }

    private TextView text(String value, int size, int color, boolean bold) {
        TextView view = new TextView(this);
        view.setText(value);
        view.setTextSize(size);
        view.setTextColor(color);
        if (bold) view.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        return view;
    }

    private int dp(int value) {
        return (int) (value * getResources().getDisplayMetrics().density + 0.5f);
    }

    @Override
    public void onBackPressed() {
        if (!"Inicio".equals(currentScreen)) {
            showScreen("Inicio");
        } else {
            super.onBackPressed();
        }
    }
}
