import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Upload, Send, LogOut, FileSpreadsheet, Loader2, BarChart3, Sparkles, MessageSquare } from "lucide-react";
import { ChartVisualization } from "@/components/ChartVisualization";
import { useToast } from "@/hooks/use-toast";

interface Message {
  role: 'user' | 'assistant';
  content: string;
}

interface Visualization {
  id: string;
  type: 'bar' | 'line' | 'pie' | 'area' | 'composed';
  config: {
    title: string;
    xAxis?: string;
    yAxis?: string;
    dataKey: string;
    secondaryDataKey?: string;
  };
  insight?: string;
}

interface FileData {
  id: string;
  name: string;
  summary?: string;
}

export default function Dashboard() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [visualizations, setVisualizations] = useState<Visualization[]>([]);
  const [chartData, setChartData] = useState<Record<string, any>[]>([]);
  const [currentFile, setCurrentFile] = useState<FileData | null>(null);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    navigate("/auth");
    toast({ title: "Logged out successfully" });
  };

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const allowedTypes = ['text/csv', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
    if (!allowedTypes.includes(file.type)) {
      toast({
        title: "Invalid file type",
        description: "Please upload a CSV or Excel file",
        variant: "destructive",
      });
      return;
    }

    setUploadingFile(true);
    
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        toast({
          title: "Authentication required",
          description: "Please log in to upload files",
          variant: "destructive",
        });
        return;
      }

      const formData = new FormData();
      formData.append('file', file);

      const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/process-file`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${session.access_token}`,
          'apikey': import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '',
        },
        body: formData,
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errorMessage = 'File processing failed';
        try {
          const errorData = JSON.parse(errorText);
          errorMessage = errorData.error || errorMessage;
        } catch {
          errorMessage = errorText || errorMessage;
        }
        throw new Error(errorMessage);
      }

      const result = await response.json();
      
      setCurrentFile({
        id: result.file_id,
        name: file.name,
        summary: result.summary,
      });

      const { data: records } = await supabase
        .from('data_records')
        .select('row_data')
        .eq('file_id', result.file_id)
        .limit(100);

      if (records) {
        const mappedData = records.map(r => r.row_data as Record<string, any>);
        console.log('📈 Chart data loaded:', mappedData.length, 'rows');
        console.log('📈 Sample data:', mappedData.slice(0, 2));
        setChartData(mappedData);
      } else {
        console.warn('⚠️ No chart data found');
      }

      const { data: vizData } = await supabase
        .from('visualizations')
        .select('*')
        .eq('file_id', result.file_id);

      if (vizData) {
        console.log('📊 Visualizations loaded:', vizData.length, vizData);
        const mappedViz = vizData.map(v => ({
          id: v.id,
          type: v.chart_type as 'bar' | 'line' | 'pie' | 'area' | 'composed',
          config: v.chart_config as any,
          insight: v.insight || undefined,
        }));
        console.log('📊 Mapped visualizations:', mappedViz);
        setVisualizations(mappedViz);
      } else {
        console.warn('⚠️ No visualizations found in database');
      }

      toast({
        title: "File processed successfully",
        description: `${result.rows_count} rows analyzed. Dashboard generated!`,
      });

      if (result.summary) {
        setMessages([
          { role: 'assistant', content: result.summary }
        ]);
      }

    } catch (error) {
      console.error('Error uploading file:', error);
      toast({
        title: "Upload failed",
        description: "Failed to process file. Please try again.",
        variant: "destructive",
      });
    } finally {
      setUploadingFile(false);
      event.target.value = '';
    }
  };

  const handleSendMessage = async () => {
    if (!input.trim() || isLoading) return;

    const userMessage: Message = { role: 'user', content: input };
    setMessages(prev => [...prev, userMessage]);
    const question = input;
    setInput("");
    setIsLoading(true);

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        throw new Error('Not authenticated');
      }

      const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/chat`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${session.access_token}`,
          'apikey': import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ 
          question,
          fileId: currentFile?.id,
          visualizations: visualizations.map(v => ({
            type: v.type,
            title: v.config.title,
            dataKey: v.config.dataKey,
            xAxis: v.config.xAxis,
            insight: v.insight
          }))
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errorMessage = 'Failed to get response from AI';
        try {
          const errorData = JSON.parse(errorText);
          errorMessage = errorData.error || errorData.details || errorMessage;
        } catch {
          errorMessage = errorText || errorMessage;
        }
        
        // Check for specific error codes
        if (response.status === 401) {
          errorMessage = 'Authentication failed. Please log in again.';
        } else if (response.status === 500 && errorMessage.includes('GEMINI_API_KEY')) {
          errorMessage = 'AI service not configured. Please set GEMINI_API_KEY in environment variables.';
        }
        
        throw new Error(errorMessage);
      }

      const result = await response.json();
      
      if (result.error) {
        throw new Error(result.error);
      }
      
      setMessages(prev => [...prev, { 
        role: 'assistant', 
        content: result.answer || 'I received an empty response. Please try again.' 
      }]);

    } catch (error) {
      console.error('Error sending message:', error);
      const errorMessage = error instanceof Error ? error.message : 'Sorry, I encountered an error. Please try again.';
      setMessages(prev => [...prev, { 
        role: 'assistant', 
        content: `Error: ${errorMessage}` 
      }]);
      toast({
        title: "Chat Error",
        description: errorMessage,
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-primary/5 to-accent/10">
      <header className="border-b border-border/50 bg-card/80 backdrop-blur-xl sticky top-0 z-50 shadow-sm">
        <div className="container mx-auto px-6 py-5 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="p-3 bg-gradient-to-br from-primary to-primary-light rounded-xl shadow-lg shadow-primary/20">
              <BarChart3 className="w-7 h-7 text-primary-foreground" />
            </div>
            <div>
              <h1 className="text-2xl font-bold bg-gradient-to-r from-primary via-primary-light to-accent bg-clip-text text-transparent">
                Zerra
              </h1>
              <p className="text-xs text-muted-foreground">AI Data Insights</p>
            </div>
          </div>
          <Button variant="outline" onClick={handleLogout} className="gap-2 hover:bg-destructive/10 hover:text-destructive hover:border-destructive/50 transition-colors">
            <LogOut className="w-4 h-4" />
            Logout
          </Button>
        </div>
      </header>

      <div className="container mx-auto px-6 py-8">
        <div className="grid lg:grid-cols-3 gap-8">
          {/* Left Panel - Upload */}
          <div className="lg:col-span-1 space-y-6">
            <Card className="border-border/50 shadow-xl bg-gradient-to-br from-card to-card/50 backdrop-blur-sm hover:shadow-2xl transition-shadow duration-300">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <FileSpreadsheet className="w-5 h-5 text-primary" />
                  Upload Data
                </CardTitle>
                <CardDescription className="text-sm">CSV or Excel files up to 20MB</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <label htmlFor="file-upload" className="block">
                  <div className="border-2 border-dashed border-border/70 rounded-xl p-10 text-center cursor-pointer hover:border-primary/70 hover:bg-primary/5 transition-all duration-300 group">
                    {uploadingFile ? (
                      <>
                        <Loader2 className="mx-auto h-14 w-14 text-primary mb-3 animate-spin" />
                        <p className="text-sm font-medium text-primary">Processing your data...</p>
                        <p className="text-xs text-muted-foreground mt-1">This may take a moment</p>
                      </>
                    ) : (
                      <>
                        <Upload className="mx-auto h-14 w-14 text-muted-foreground group-hover:text-primary transition-colors mb-3" />
                        <p className="text-sm font-medium text-foreground group-hover:text-primary transition-colors">Click to upload</p>
                        <p className="text-xs text-muted-foreground mt-1">CSV or Excel files</p>
                      </>
                    )}
                  </div>
                  <Input
                    id="file-upload"
                    type="file"
                    className="hidden"
                    accept=".csv,.xlsx,.xls"
                    onChange={handleFileUpload}
                    disabled={uploadingFile}
                  />
                </label>

                {currentFile && (
                  <Card className="p-4 bg-gradient-to-br from-primary/15 via-primary/10 to-accent/10 border-primary/30 shadow-lg">
                    <div className="flex items-start gap-3">
                      <div className="p-2 bg-primary/20 rounded-lg">
                        <FileSpreadsheet className="h-5 w-5 text-primary flex-shrink-0" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-sm truncate text-foreground">{currentFile.name}</p>
                        {currentFile.summary && (
                          <p className="text-xs text-muted-foreground mt-2 leading-relaxed">{currentFile.summary}</p>
                        )}
                      </div>
                    </div>
                  </Card>
                )}
              </CardContent>
            </Card>

            <Card className="border-border/50 shadow-xl bg-gradient-to-br from-accent/10 via-primary/10 to-accent/5 backdrop-blur-sm">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <Sparkles className="w-5 h-5 text-accent" />
                  AI Capabilities
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="flex items-start gap-3 p-2 rounded-lg hover:bg-accent/10 transition-colors">
                  <div className="w-2 h-2 rounded-full bg-accent mt-1.5 shadow-lg shadow-accent/50"></div>
                  <p className="text-foreground/90">Natural language data queries</p>
                </div>
                <div className="flex items-start gap-3 p-2 rounded-lg hover:bg-accent/10 transition-colors">
                  <div className="w-2 h-2 rounded-full bg-accent mt-1.5 shadow-lg shadow-accent/50"></div>
                  <p className="text-foreground/90">Auto-generated visualizations</p>
                </div>
                <div className="flex items-start gap-3 p-2 rounded-lg hover:bg-accent/10 transition-colors">
                  <div className="w-2 h-2 rounded-full bg-accent mt-1.5 shadow-lg shadow-accent/50"></div>
                  <p className="text-foreground/90">Smart insights & analysis</p>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Right Panel - Dashboards and Chat */}
          <div className="lg:col-span-2 space-y-6">
            {/* Visualizations */}
            {visualizations.length > 0 && (
              <div className="space-y-4">
                <h2 className="text-xl font-semibold bg-gradient-to-r from-primary to-accent bg-clip-text text-transparent">
                  Generated Dashboards
                </h2>
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                  {visualizations.map((viz) => (
                    <ChartVisualization
                      key={viz.id}
                      type={viz.type}
                      config={viz.config}
                      data={chartData}
                      insight={viz.insight}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Chat Interface */}
            <Card className="border-border/50 shadow-xl h-[550px] bg-gradient-to-br from-card to-card/50 backdrop-blur-sm">
              <CardHeader className="border-b border-border/50 bg-gradient-to-r from-primary/5 to-accent/5">
                <CardTitle className="flex items-center gap-2 text-lg">
                  <MessageSquare className="w-5 h-5 text-primary" />
                  AI Assistant
                </CardTitle>
                <CardDescription>Ask questions in natural language</CardDescription>
              </CardHeader>
              <CardContent className="p-0 flex flex-col h-[calc(100%-6rem)]">
                <div className="flex-1 overflow-y-auto p-6 space-y-4">
                  {messages.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-center">
                      <div className="space-y-4 max-w-md">
                        <div className="text-4xl animate-glow-pulse">🤖</div>
                        <p className="text-muted-foreground text-sm">
                          Upload your data and ask me anything about your business metrics
                        </p>
                      </div>
                    </div>
                  ) : (
                    messages.map((message, index) => (
                      <div
                        key={index}
                        className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'} animate-slide-up`}
                      >
                        <div
                          className={`max-w-[80%] rounded-lg p-4 ${
                            message.role === 'user'
                              ? 'bg-gradient-to-br from-primary to-primary-light text-primary-foreground'
                              : 'bg-muted/50 backdrop-blur border border-primary/10'
                          }`}
                        >
                          <p className="text-sm whitespace-pre-wrap">{message.content}</p>
                        </div>
                      </div>
                    ))
                  )}
                  {isLoading && (
                    <div className="flex justify-start animate-slide-up">
                      <div className="bg-muted/50 backdrop-blur border border-primary/10 rounded-lg p-4">
                        <div className="flex space-x-2">
                          <div className="w-2 h-2 bg-primary rounded-full animate-bounce" style={{ animationDelay: '0ms' }}></div>
                          <div className="w-2 h-2 bg-primary rounded-full animate-bounce" style={{ animationDelay: '150ms' }}></div>
                          <div className="w-2 h-2 bg-primary rounded-full animate-bounce" style={{ animationDelay: '300ms' }}></div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="border-t border-border/50 p-4 bg-card/50">
                  <div className="flex gap-2">
                    <Textarea
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          handleSendMessage();
                        }
                      }}
                      placeholder="Ask a question about your data..."
                      className="resize-none border-border/50"
                      rows={2}
                    />
                    <Button
                      onClick={handleSendMessage}
                      disabled={isLoading || !input.trim()}
                      className="bg-gradient-to-r from-primary to-primary-light hover:opacity-90"
                    >
                      <Send className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
