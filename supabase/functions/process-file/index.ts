import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";
import * as XLSX from "https://esm.sh/xlsx@0.18.5";
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
};

serve(async (req) => {
  // Handle CORS preflight requests
  if (req.method === 'OPTIONS') {
    return new Response(null, { 
      status: 200,
      headers: corsHeaders 
    });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseKey =
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ??
      Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ??
      Deno.env.get('SUPABASE_ANON_KEY') ?? '';

    if (!supabaseUrl || !supabaseKey) {
      throw new Error('Missing Supabase environment variables');
    }

    const supabaseClient = createClient(
      supabaseUrl,
      supabaseKey,
      {
        global: {
          headers: { Authorization: req.headers.get('Authorization') ?? '' },
        },
      }
    );

    const authHeader = req.headers.get('Authorization') || '';
    const jwt = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : authHeader;

    const { data: { user }, error: authError } = await supabaseClient.auth.getUser(jwt);
    if (authError) {
      console.error('Auth error:', authError.message);
    }
    if (!user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const formData = await req.formData();
    const file = formData.get('file') as File;
    
    if (!file) {
      return new Response(JSON.stringify({ error: 'No file provided' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    console.log(`Processing file: ${file.name}, type: ${file.type}, size: ${file.size}`);

    // Create file record
    const { data: fileRecord, error: fileError } = await supabaseClient
      .from('uploaded_files')
      .insert({
        user_id: user.id,
        file_name: file.name,
        file_type: file.type,
        file_size: file.size,
        status: 'processing',
      })
      .select()
      .single();

    if (fileError) {
      console.error('Error creating file record:', fileError);
      return new Response(JSON.stringify({ error: 'Failed to create file record' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Parse CSV/Excel with proper handling and sanitization
    let rows: Record<string, any>[] = [];

    const isExcel = file.type.includes('spreadsheet') || /\.(xlsx|xls)$/i.test(file.name);
    const isCsv = file.type === 'text/csv' || /\.csv$/i.test(file.name);

    if (isExcel) {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const sheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[sheetName];
      rows = XLSX.utils.sheet_to_json(worksheet, { defval: '' }) as Record<string, any>[];
    } else if (isCsv) {
      const text = await file.text();
      rows = parseCSV(text);
    } else {
      return new Response(JSON.stringify({ error: 'Unsupported file type' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Sanitize null bytes and problematic characters
    rows = rows.map(sanitizeRow);

    console.log(`Parsed ${rows.length} rows from ${file.name}`);

    if (rows.length === 0) {
      return new Response(JSON.stringify({ error: 'No data found in file' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Store parsed data in batches to avoid payload limits
    const chunkSize = 500;
    for (let i = 0; i < rows.length; i += chunkSize) {
      const chunk = rows.slice(i, i + chunkSize);
      const dataRecords = chunk.map(row => ({
        file_id: fileRecord.id,
        row_data: row,
      }));

      const { error: recordsError } = await supabaseClient
        .from('data_records')
        .insert(dataRecords);

      if (recordsError) {
        console.error('Error storing data records:', recordsError);
        return new Response(JSON.stringify({ error: 'Failed to store data records' }), {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    // Generate insights and visualizations using Gemini
    const insights = await generateInsights(rows, file.name);
    
    // Store visualizations
    const visualizations = insights.visualizations.map((viz: any) => ({
      file_id: fileRecord.id,
      user_id: user.id,
      chart_type: viz.type,
      chart_config: viz.config,
      insight: viz.insight,
    }));

    const { error: vizError } = await supabaseClient
      .from('visualizations')
      .insert(visualizations);

    if (vizError) {
      console.error('Error storing visualizations:', vizError);
    }

    // Update file status
    await supabaseClient
      .from('uploaded_files')
      .update({ status: 'completed' })
      .eq('id', fileRecord.id);

    return new Response(
      JSON.stringify({
        success: true,
        file_id: fileRecord.id,
        rows_count: rows.length,
        summary: insights.summary,
        visualizations: insights.visualizations,
      }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  } catch (error) {
    console.error('Error in process-file function:', error);
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : 'Unknown error' }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }
});

function sanitizeValue(value: any): any {
  if (typeof value === 'string') {
    // Remove null bytes and control characters that Postgres rejects
    return value.replace(/\u0000/g, '');
  }
  return value;
}

function sanitizeRow(row: Record<string, any>): Record<string, any> {
  const clean: Record<string, any> = {};
  for (const key in row) {
    const v = row[key];
    if (Array.isArray(v)) {
      clean[key] = v.map(sanitizeValue);
    } else if (v && typeof v === 'object') {
      clean[key] = sanitizeRow(v as Record<string, any>);
    } else {
      clean[key] = sanitizeValue(v);
    }
  }
  return clean;
}

function parseCSV(text: string): Record<string, any>[] {
  const lines = text.split('\n').filter(line => line.trim());
  if (lines.length === 0) return [];

  const headers = lines[0].split(',').map(h => h.trim().replace(/['"]/g, ''));
  const rows = [];

  for (let i = 1; i < lines.length; i++) {
    const values = lines[i].split(',').map(v => v.trim().replace(/['"]/g, ''));
    const row: Record<string, any> = {};
    
    headers.forEach((header, index) => {
      const value = values[index] || '';
      // Try to parse as number
      const numValue = parseFloat(value);
      row[header] = isNaN(numValue) ? value : numValue;
    });
    
    rows.push(row);
  }

  return rows;
}

async function generateInsights(data: Record<string, any>[], fileName: string) {
  const GEMINI_API_KEY = Deno.env.get('GEMINI_API_KEY');
  
  if (!GEMINI_API_KEY) {
    console.error('GEMINI_API_KEY not configured');
    return generateBasicInsights(data);
  }

  try {
    const dataPreview = data.slice(0, 10);
    const headers = Object.keys(data[0] || {});
    
    const prompt = `Analyze this dataset from file "${fileName}":

Headers: ${headers.join(', ')}
Sample data (first 10 rows): ${JSON.stringify(dataPreview, null, 2)}
Total rows: ${data.length}

Analyze the data structure and generate 4-6 diverse, meaningful visualizations that provide different insights.

CRITICAL RULES:
1. NEVER use ID columns (id, _id, created_at, updated_at) for visualization - they are not meaningful metrics
2. Prefer meaningful metric columns like: price, quantity, amount, total, revenue, sales, count, value, cost
3. Use categorical columns like: location, product, type, status, category, store, region, country, city for grouping
4. Use date/time columns (date, time, day, month, year) for x-axis in time series charts
5. Generate different chart types: bar (distributions), line (trends), area (cumulative), pie (proportions), composed (comparisons)

Return ONLY valid JSON (no markdown, no code blocks):
{
  "summary": "Brief overview of the data and key findings",
  "visualizations": [
    {
      "type": "bar|line|pie|area|composed",
      "config": {
        "title": "Descriptive chart title (e.g., 'Total Sales by Store')",
        "xAxis": "exact column name from headers for x-axis (use categorical or date columns)",
        "yAxis": "exact column name from headers for y-axis (use metric columns)",
        "dataKey": "exact column name from headers to visualize (must be a metric column)",
        "secondaryDataKey": "exact column name for secondary metric (optional, for composed charts only)"
      },
      "insight": "Key insight or finding from this visualization"
    }
  ]
}

IMPORTANT: 
- Use exact column names from the headers
- Generate 4-6 different visualizations showing various aspects
- Avoid ID columns completely
- Focus on business metrics and meaningful comparisons`;

    const fullPrompt = `You are a data analyst. Always respond with valid JSON only.\n\n${prompt}`;

    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${GEMINI_API_KEY}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        contents: [{
          parts: [{
            text: fullPrompt
          }]
        }],
        generationConfig: {
          temperature: 0.3,
          maxOutputTokens: 3000,
        },
      }),
    });

    if (!response.ok) {
      console.error('Gemini API error:', response.status, await response.text());
      return generateBasicInsights(data);
    }

    const result = await response.json();
    const content = result.candidates?.[0]?.content?.parts?.[0]?.text || '';
    
    console.log('Gemini response content:', content);
    
    // Extract JSON from response - try multiple strategies
    let insights = null;
    
    // Strategy 1: Try to parse the entire content as JSON
    try {
      insights = JSON.parse(content.trim());
    } catch (e) {
      // Strategy 2: Extract JSON from markdown code blocks
      const codeBlockMatch = content.match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/);
      if (codeBlockMatch) {
        try {
          insights = JSON.parse(codeBlockMatch[1]);
        } catch (e2) {
          console.error('Failed to parse JSON from code block:', e2);
        }
      }
      
      // Strategy 3: Extract JSON object from text
      if (!insights) {
        const jsonMatch = content.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          try {
            insights = JSON.parse(jsonMatch[0]);
          } catch (e3) {
            console.error('Failed to parse extracted JSON:', e3);
          }
        }
      }
    }
    
    if (insights && insights.visualizations && Array.isArray(insights.visualizations)) {
      console.log(`✅ Generated ${insights.visualizations.length} visualizations from AI`);
      // Validate that we have at least some visualizations
      if (insights.visualizations.length > 0) {
        return insights;
      }
    }
    
    console.log('⚠️ AI response invalid, falling back to basic insights');
    return generateBasicInsights(data);
  } catch (error) {
    console.error('Error generating insights with Gemini:', error);
    return generateBasicInsights(data);
  }
}

function generateBasicInsights(data: Record<string, any>[]) {
  const headers = Object.keys(data[0] || {});
  if (headers.length === 0) {
    return {
      summary: `Dataset contains ${data.length} rows but no columns were detected.`,
      visualizations: [],
    };
  }

  // Filter out ID columns and timestamp columns that aren't useful for visualization
  const skipColumns = ['id', 'created_at', 'updated_at', '_id'];
  const meaningfulHeaders = headers.filter(h => 
    !skipColumns.some(skip => h.toLowerCase().includes(skip.toLowerCase()))
  );

  // Find numeric columns (excluding IDs)
  const numericColumns = meaningfulHeaders.filter(h => {
    const sampleValue = data[0]?.[h];
    return typeof sampleValue === 'number' && !isNaN(sampleValue) && isFinite(sampleValue);
  });
  
  // Find string/categorical columns
  const stringColumns = meaningfulHeaders.filter(h => {
    const sampleValue = data[0]?.[h];
    return typeof sampleValue === 'string' && !numericColumns.includes(h);
  });

  // Find date/time columns
  const dateColumns = meaningfulHeaders.filter(h => {
    const colName = h.toLowerCase();
    return (colName.includes('date') || colName.includes('time') || colName.includes('day') || colName.includes('month') || colName.includes('year')) &&
           !numericColumns.includes(h);
  });

  // Find meaningful metric columns (price, quantity, amount, total, etc.)
  const metricColumns = numericColumns.filter(h => {
    const colName = h.toLowerCase();
    return colName.includes('price') || colName.includes('quantity') || colName.includes('amount') || 
           colName.includes('total') || colName.includes('revenue') || colName.includes('sales') ||
           colName.includes('count') || colName.includes('value') || colName.includes('cost');
  });

  // Find category columns (location, product, type, status, etc.)
  const categoryColumns = stringColumns.filter(h => {
    const colName = h.toLowerCase();
    return colName.includes('location') || colName.includes('product') || colName.includes('type') ||
           colName.includes('status') || colName.includes('category') || colName.includes('store') ||
           colName.includes('region') || colName.includes('country') || colName.includes('city');
  });

  const visualizations = [];

  // Chart 1: Sales/Revenue by Category (most common use case)
  if (metricColumns.length > 0 && categoryColumns.length > 0) {
    const metric = metricColumns[0];
    const category = categoryColumns[0];
    visualizations.push({
      type: 'bar',
      config: {
        title: `${metric} by ${category}`,
        xAxis: category,
        yAxis: metric,
        dataKey: metric,
      },
      insight: `Distribution of ${metric} across different ${category} categories`,
    });
  }

  // Chart 2: Time series trend if we have date/time column
  if (dateColumns.length > 0 && metricColumns.length > 0) {
    const dateCol = dateColumns[0];
    const metric = metricColumns[0];
    visualizations.push({
      type: 'line',
      config: {
        title: `${metric} Over Time`,
        xAxis: dateCol,
        yAxis: metric,
        dataKey: metric,
      },
      insight: `Trend analysis showing how ${metric} changes over time`,
    });
  }

  // Chart 3: Quantity/Count distribution
  if (metricColumns.length > 1) {
    const metric = metricColumns[1];
    const xAxis = categoryColumns[0] || stringColumns[0] || meaningfulHeaders[0];
    visualizations.push({
      type: 'bar',
      config: {
        title: `${metric} Distribution`,
        xAxis: xAxis,
        yAxis: metric,
        dataKey: metric,
      },
      insight: `Distribution analysis of ${metric} values`,
    });
  }

  // Chart 4: Pie chart for top categories (if we have categorical data)
  if (categoryColumns.length > 0 && metricColumns.length > 0 && data.length <= 50) {
    visualizations.push({
      type: 'pie',
      config: {
        title: `${metricColumns[0]} by ${categoryColumns[0]}`,
        xAxis: categoryColumns[0],
        yAxis: metricColumns[0],
        dataKey: metricColumns[0],
      },
      insight: `Proportional distribution of ${metricColumns[0]} across ${categoryColumns[0]} categories`,
    });
  }

  // Chart 5: Area chart for cumulative trends
  if (dateColumns.length > 0 && metricColumns.length > 0 && visualizations.length < 5) {
    const dateCol = dateColumns[0];
    const metric = metricColumns[dateColumns.length > 0 ? 0 : 1];
    visualizations.push({
      type: 'area',
      config: {
        title: `${metric} Cumulative Trend`,
        xAxis: dateCol,
        yAxis: metric,
        dataKey: metric,
      },
      insight: `Cumulative trend showing the growth of ${metric} over time`,
    });
  }

  // Chart 6: Composed chart comparing two metrics
  if (metricColumns.length >= 2 && categoryColumns.length > 0) {
    visualizations.push({
      type: 'composed',
      config: {
        title: `${metricColumns[0]} vs ${metricColumns[1]}`,
        xAxis: categoryColumns[0] || stringColumns[0] || meaningfulHeaders[0],
        yAxis: metricColumns[0],
        dataKey: metricColumns[0],
        secondaryDataKey: metricColumns[1],
      },
      insight: `Comparison of ${metricColumns[0]} (bars) and ${metricColumns[1]} (line) to identify relationships`,
    });
  }

  // Fallback charts if we don't have enough meaningful columns
  if (visualizations.length === 0) {
    // Use first available numeric and string columns
    if (numericColumns.length > 0 && stringColumns.length > 0) {
      visualizations.push({
        type: 'bar',
        config: {
          title: `${numericColumns[0]} by ${stringColumns[0]}`,
          xAxis: stringColumns[0],
          yAxis: numericColumns[0],
          dataKey: numericColumns[0],
        },
        insight: `Distribution of ${numericColumns[0]} across ${stringColumns[0]}`,
      });
    } else if (numericColumns.length >= 2) {
      visualizations.push({
        type: 'line',
        config: {
          title: `${numericColumns[0]} vs ${numericColumns[1]}`,
          xAxis: meaningfulHeaders[0],
          yAxis: numericColumns[0],
          dataKey: numericColumns[0],
        },
        insight: `Trend comparison of numeric values`,
      });
    }
  }

  // Ensure we have at least 3-4 charts if possible
  if (visualizations.length < 3 && numericColumns.length > 0) {
    // Add more charts using different numeric columns
    const usedMetrics = new Set(visualizations.map(v => v.config.dataKey));
    const unusedMetrics = numericColumns.filter(m => !usedMetrics.has(m));
    
    unusedMetrics.slice(0, 3 - visualizations.length).forEach((metric, idx) => {
      const xAxis = categoryColumns[0] || stringColumns[0] || meaningfulHeaders[0];
      visualizations.push({
        type: idx % 2 === 0 ? 'bar' : 'line',
        config: {
          title: `${metric} Analysis`,
          xAxis: xAxis,
          yAxis: metric,
          dataKey: metric,
        },
        insight: `Analysis of ${metric} values in the dataset`,
      });
    });
  }

  return {
    summary: `Dataset contains ${data.length} rows and ${headers.length} columns: ${headers.join(', ')}. Generated ${visualizations.length} visualizations using ${numericColumns.length} numeric columns and ${categoryColumns.length} category columns.`,
    visualizations: visualizations.length > 0 ? visualizations : [{
      type: 'bar',
      config: {
        title: 'Data Overview',
        xAxis: meaningfulHeaders[0] || 'Index',
        yAxis: meaningfulHeaders[1] || meaningfulHeaders[0] || 'Value',
        dataKey: meaningfulHeaders[1] || meaningfulHeaders[0] || 'Value',
      },
      insight: 'Basic data distribution overview',
    }],
  };
}
