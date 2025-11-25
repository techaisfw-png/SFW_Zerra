import { Card } from "@/components/ui/card";
import { BarChart, Bar, LineChart, Line, PieChart, Pie, AreaChart, Area, ComposedChart, Cell, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';

interface ChartVisualizationProps {
  type: 'bar' | 'line' | 'pie' | 'area' | 'composed';
  config: {
    title: string;
    xAxis?: string;
    yAxis?: string;
    dataKey: string;
    secondaryDataKey?: string;
  };
  data: Record<string, any>[];
  insight?: string;
}

const COLORS = [
  'hsl(var(--primary))', 
  'hsl(var(--accent))', 
  'hsl(var(--primary-light))', 
  'hsl(var(--accent-glow))',
  '#8b5cf6', 
  '#06b6d4',
  '#f59e0b',
  '#10b981'
];

const formatCurrency = (value: number) => {
  return `₹${value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export function ChartVisualization({ type, config, data, insight }: ChartVisualizationProps) {
  // Validate data and config
  if (!data || data.length === 0) {
    return (
      <Card className="p-6">
        <p className="text-muted-foreground">No data available for this chart</p>
      </Card>
    );
  }

  // Check if required keys exist in data
  const sampleRow = data[0];
  const missingKeys: string[] = [];
  
  if (config.dataKey && !(config.dataKey in sampleRow)) {
    missingKeys.push(config.dataKey);
  }
  if (config.xAxis && !(config.xAxis in sampleRow)) {
    missingKeys.push(config.xAxis);
  }
  if (config.secondaryDataKey && !(config.secondaryDataKey in sampleRow)) {
    missingKeys.push(config.secondaryDataKey);
  }

  if (missingKeys.length > 0) {
    console.warn(`⚠️ Chart "${config.title}" missing data keys:`, missingKeys);
    return (
      <Card className="p-6">
        <h3 className="text-lg font-bold mb-2">{config.title}</h3>
        <p className="text-muted-foreground text-sm">
          Chart configuration error: Missing data columns ({missingKeys.join(', ')})
        </p>
      </Card>
    );
  }

  const renderChart = () => {
    switch (type) {
      case 'bar':
        return (
          <ResponsiveContainer width="100%" height={400}>
            <BarChart data={data} margin={{ top: 10, right: 10, left: 0, bottom: 60 }}>
              <defs>
                <linearGradient id="barGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.8}/>
                  <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0.3}/>
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" opacity={0.3} />
              <XAxis 
                dataKey={config.xAxis} 
                stroke="hsl(var(--muted-foreground))" 
                tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }}
                tickLine={false}
                angle={-45}
                textAnchor="end"
                height={60}
              />
              <YAxis 
                stroke="hsl(var(--muted-foreground))" 
                tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }}
                tickLine={false}
              />
              <Tooltip 
                contentStyle={{ 
                  backgroundColor: 'hsl(var(--card))', 
                  border: '1px solid hsl(var(--primary) / 0.3)',
                  borderRadius: '12px',
                  boxShadow: '0 10px 30px -5px hsl(var(--primary) / 0.2)'
                }}
                cursor={{ fill: 'hsl(var(--primary) / 0.1)' }}
                formatter={(value: number) => formatCurrency(value)}
              />
              <Bar 
                dataKey={config.dataKey} 
                fill="url(#barGradient)" 
                radius={[8, 8, 0, 0]}
                animationDuration={800}
              />
            </BarChart>
          </ResponsiveContainer>
        );

      case 'line':
        return (
          <ResponsiveContainer width="100%" height={400}>
            <LineChart data={data} margin={{ top: 10, right: 10, left: 0, bottom: 60 }}>
              <defs>
                <linearGradient id="lineGradient" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="5%" stopColor="hsl(var(--primary))" />
                  <stop offset="95%" stopColor="hsl(var(--accent))" />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" opacity={0.3} />
              <XAxis 
                dataKey={config.xAxis} 
                stroke="hsl(var(--muted-foreground))"
                tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }}
                tickLine={false}
                angle={-45}
                textAnchor="end"
                height={60}
              />
              <YAxis 
                stroke="hsl(var(--muted-foreground))"
                tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }}
                tickLine={false}
              />
              <Tooltip 
                contentStyle={{ 
                  backgroundColor: 'hsl(var(--card))', 
                  border: '1px solid hsl(var(--primary) / 0.3)',
                  borderRadius: '12px',
                  boxShadow: '0 10px 30px -5px hsl(var(--primary) / 0.2)'
                }}
                formatter={(value: number) => formatCurrency(value)}
              />
              <Line 
                type="monotone" 
                dataKey={config.dataKey} 
                stroke="url(#lineGradient)" 
                strokeWidth={3}
                dot={{ fill: 'hsl(var(--primary))', r: 4 }}
                activeDot={{ r: 6, fill: 'hsl(var(--accent))' }}
                animationDuration={800}
              />
            </LineChart>
          </ResponsiveContainer>
        );

      case 'area':
        return (
          <ResponsiveContainer width="100%" height={400}>
            <AreaChart data={data} margin={{ top: 10, right: 10, left: 0, bottom: 60 }}>
              <defs>
                <linearGradient id="areaGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.8}/>
                  <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0.1}/>
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" opacity={0.3} />
              <XAxis 
                dataKey={config.xAxis} 
                stroke="hsl(var(--muted-foreground))"
                tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }}
                tickLine={false}
                angle={-45}
                textAnchor="end"
                height={60}
              />
              <YAxis 
                stroke="hsl(var(--muted-foreground))"
                tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }}
                tickLine={false}
              />
              <Tooltip 
                contentStyle={{ 
                  backgroundColor: 'hsl(var(--card))', 
                  border: '1px solid hsl(var(--primary) / 0.3)',
                  borderRadius: '12px',
                  boxShadow: '0 10px 30px -5px hsl(var(--primary) / 0.2)'
                }}
                formatter={(value: number) => formatCurrency(value)}
              />
              <Area
                type="monotone"
                dataKey={config.dataKey}
                stroke="hsl(var(--primary))"
                strokeWidth={3}
                fill="url(#areaGradient)"
                animationDuration={800}
              />
            </AreaChart>
          </ResponsiveContainer>
        );

      case 'pie':
        const topData = data.slice(0, 8);
        return (
          <ResponsiveContainer width="100%" height={400}>
            <PieChart>
              <defs>
                {COLORS.map((color, i) => (
                  <linearGradient id={`pieGrad${i}`} key={i} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={color} stopOpacity={0.9}/>
                    <stop offset="95%" stopColor={color} stopOpacity={0.6}/>
                  </linearGradient>
                ))}
              </defs>
              <Pie
                data={topData}
                dataKey={config.dataKey}
                nameKey={config.xAxis}
                cx="50%"
                cy="45%"
                innerRadius={60}
                outerRadius={100}
                paddingAngle={3}
                label={({ percent }) => `${(percent * 100).toFixed(0)}%`}
                animationDuration={800}
              >
                {topData.map((_, index) => (
                  <Cell 
                    key={`cell-${index}`} 
                    fill={`url(#pieGrad${index % COLORS.length})`}
                    stroke="hsl(var(--background))"
                    strokeWidth={2}
                  />
                ))}
              </Pie>
              <Tooltip 
                contentStyle={{ 
                  backgroundColor: 'hsl(var(--card))', 
                  border: '1px solid hsl(var(--primary) / 0.3)',
                  borderRadius: '12px',
                  boxShadow: '0 10px 30px -5px hsl(var(--primary) / 0.2)'
                }}
                formatter={(value: number) => formatCurrency(value)}
              />
              <Legend
                wrapperStyle={{ paddingTop: '10px' }}
                layout="horizontal"
                align="center"
                verticalAlign="bottom"
                iconSize={10}
                formatter={(value) => {
                  const str = String(value || '');
                  return str.length > 15 ? str.substring(0, 15) + '...' : str;
                }}
              />
            </PieChart>
          </ResponsiveContainer>
        );

      case 'composed':
        return (
          <ResponsiveContainer width="100%" height={400}>
            <ComposedChart data={data} margin={{ top: 10, right: 10, left: 0, bottom: 60 }}>
              <defs>
                <linearGradient id="compBarGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.8}/>
                  <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0.3}/>
                </linearGradient>
                <linearGradient id="compLineGrad" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="5%" stopColor="hsl(var(--accent))" />
                  <stop offset="95%" stopColor="hsl(var(--accent-glow))" />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" opacity={0.3} />
              <XAxis 
                dataKey={config.xAxis} 
                stroke="hsl(var(--muted-foreground))"
                tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }}
                tickLine={false}
                angle={-45}
                textAnchor="end"
                height={60}
              />
              <YAxis 
                stroke="hsl(var(--muted-foreground))"
                tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }}
                tickLine={false}
              />
              <Tooltip 
                contentStyle={{ 
                  backgroundColor: 'hsl(var(--card))', 
                  border: '1px solid hsl(var(--primary) / 0.3)',
                  borderRadius: '12px',
                  boxShadow: '0 10px 30px -5px hsl(var(--primary) / 0.2)'
                }}
                formatter={(value: number) => formatCurrency(value)}
              />
              <Bar
                dataKey={config.dataKey} 
                fill="url(#compBarGrad)" 
                radius={[8, 8, 0, 0]}
              />
              {config.secondaryDataKey && (
                <Line 
                  type="monotone" 
                  dataKey={config.secondaryDataKey} 
                  stroke="url(#compLineGrad)" 
                  strokeWidth={3}
                  dot={{ fill: 'hsl(var(--accent))', r: 4 }}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        );

      default:
        return null;
    }
  };

  return (
    <Card className="p-6 bg-gradient-to-br from-card/95 via-card to-primary/5 backdrop-blur-sm border-primary/20 hover:border-primary/40 transition-all duration-300 hover:shadow-xl hover:shadow-primary/10 animate-fade-in group">
      <div className="flex items-start justify-between mb-4">
        <h3 className="text-lg font-bold bg-gradient-to-r from-primary via-primary-light to-accent bg-clip-text text-transparent group-hover:from-accent group-hover:to-primary transition-all duration-500">
          {config.title}
        </h3>
      </div>
      <div className="relative">
        {renderChart()}
      </div>
      {insight && (
        <div className="mt-6 p-4 rounded-lg bg-gradient-to-r from-primary/10 via-accent/10 to-primary/10 border border-primary/20 backdrop-blur-sm">
          <p className="text-sm text-foreground/90 leading-relaxed flex items-start gap-2">
            <span className="text-xl">💡</span>
            <span className="flex-1">{insight}</span>
          </p>
        </div>
      )}
    </Card>
  );
}
