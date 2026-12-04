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

    private final int background = Color.rgb(7, 17, 31);
    private final int panel = Color.rgb(16, 31, 49);
    private final int accent = Color.rgb(0, 214, 160);
    private final int muted = Color.rgb(151, 169, 190);
    private final int white = Color.WHITE;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(background);
        getWindow().setNavigationBarColor(background);

        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(background);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(22), dp(28), dp(22), dp(30));

        scroll.addView(root);
        setContentView(scroll);

        android.widget.ImageView logo = new android.widget.ImageView(this);
        logo.setImageResource(R.drawable.trevaliq_logo);
        logo.setScaleType(android.widget.ImageView.ScaleType.FIT_CENTER);
        logo.setAdjustViewBounds(true);

        LinearLayout.LayoutParams logoParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(125)
        );
        logoParams.bottomMargin = dp(22);
        logo.setLayoutParams(logoParams);
        root.addView(logo);

        root.addView(text("Tu mercado. Tu estrategia.", 25, white, true));
        root.addView(text("Tu control.", 25, white, true));

        TextView intro = text(
            "Tu centro de operaciones para observar el mercado, " +
            "organizar tus estrategias y controlar el riesgo.",
            14, muted, false
        );
        intro.setPadding(0, dp(12), 0, dp(24));
        root.addView(intro);

        root.addView(sectionTitle("PANEL PRINCIPAL"));

        LinearLayout status = card();
        status.addView(text("ESTADO DE LA PLATAFORMA", 11, muted, true));
        status.addView(text("Modo demostración", 20, accent, true));
        status.addView(text(
            "Los datos mostrados en esta versión son ilustrativos. " +
            "Todavía no hay conexión con exchanges.",
            13, muted, false
        ));
        root.addView(status);

        root.addView(sectionTitle("CENTRO DE CONTROL"));

        root.addView(infoCard("Mercados", "Preparado para integrar fuentes de precios."));
        root.addView(infoCard("Gestión de riesgo", "Próximamente: límites y reglas de exposición."));
        root.addView(infoCard("Alertas", "Próximamente: alertas configurables."));
        root.addView(infoCard("Historial", "Próximamente: registro de actividad y eventos."));

        TextView footer = text(
            "TREVALIQ by YEMG\nTu mercado. Tu estrategia. Tu control.",
            12, muted, false
        );
        footer.setGravity(Gravity.CENTER);
        footer.setPadding(0, dp(30), 0, dp(10));
        root.addView(footer);
    }

    private TextView sectionTitle(String value) {
        TextView view = text(value, 12, accent, true);
        view.setPadding(0, dp(24), 0, dp(12));
        return view;
    }

    private LinearLayout card() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(18), dp(18), dp(18), dp(18));
        box.setBackgroundColor(panel);
        return box;
    }

    private View infoCard(String title, String description) {
        LinearLayout box = card();
        TextView heading = text(title, 18, white, true);
        box.addView(heading);

        TextView detail = text(description, 13, muted, false);
        detail.setPadding(0, dp(7), 0, 0);
        box.addView(detail);

        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        params.bottomMargin = dp(12);
        box.setLayoutParams(params);
        return box;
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
}
