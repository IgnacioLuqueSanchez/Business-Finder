// export.js - Función para descargar los resultados en Excel con categorías en japonés

// ✅ Aseguramos que negociosData esté disponible globalmente
if (typeof window.negociosData === "undefined") {
    window.negociosData = [];
}

function descargarExcel() {
    if (negociosData.length === 0) {
        alert("⚠️ ダウンロードするデータがありません。");
        return;
    }

    const wsData = [
        ["名前", "住所", "電話番号", "カテゴリ", "評価", "Webサイト", "営業時間"]
    ];

    negociosData.forEach(place => {
        // ⏰ Horarios
        const horario = place.opening_hours?.weekday_text 
            ? place.opening_hours.weekday_text.join("\n") 
            : "利用不可";

        // ⭐ Calificación
        const rating = place.rating 
            ? `${place.rating} / 5`
            : "評価なし";

        // 🈯 Categoría traducida (usando window.categoriasTraducidas directamente)
        let categoriaTraducida = "未分類";
        if (place.types?.length > 0) {
            const tipo = place.types[0];
            categoriaTraducida = categoriasTraducidas[tipo] || categoriasTraducidas[tipo.replace(/_/g, " ")] || tipo;
        }

        // 📄 Agregar fila al Excel
        wsData.push([
            place.name || "名前不明",
            place.formatted_address || "住所不明",
            place.formatted_phone_number || "利用不可",
            categoriaTraducida,
            rating,
            place.website || "利用不可",
            horario
        ]);
    });

    // 📥 Crear y descargar archivo Excel
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "結果");
    XLSX.writeFile(wb, "business_results.xlsx");
}

// 🔘 Conectar botón de descarga
document.getElementById("download-excel").addEventListener("click", descargarExcel);



