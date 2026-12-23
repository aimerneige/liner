package api

import (
	"errors"
	"strings"
	"unicode"

	"github.com/gin-gonic/gin"

	"liner/internal/langtag"
	"liner/internal/llm"
)

// The LLM is saved as a whole, like the Navidrome connection.
const (
	setLLMEndpoint = "llmEndpoint"
	setLLMModel    = "llmModel"
	setLLMKey      = "llmKey"
)

// llmConfig is the LLM in effect: saved, else the environment's.
func (s *Server) llmConfig() llm.Config {
	if ep, ok := s.saved.get(setLLMEndpoint); ok {
		model, _ := s.saved.get(setLLMModel)
		key, _ := s.saved.get(setLLMKey)
		return llm.Config{Endpoint: ep, Model: model, Key: key}
	}
	return llm.Config{Endpoint: s.cfg.LLMEndpoint, Model: s.cfg.LLMModel, Key: s.cfg.LLMKey}
}

// llmView never includes the key, only whether there is one.
type llmView struct {
	Endpoint string `json:"endpoint"`
	Model    string `json:"model"`
	KeySet   bool   `json:"keySet"`
	Ready    bool   `json:"ready"`
	Saved    bool   `json:"saved"`
	// the environment's, which clearing returns to
	DefaultEndpoint string `json:"defaultEndpoint"`
	DefaultModel    string `json:"defaultModel"`
	DefaultKeySet   bool   `json:"defaultKeySet"`
}

func (s *Server) llmView() llmView {
	cfg := s.llmConfig()
	_, saved := s.saved.get(setLLMEndpoint)
	return llmView{
		Endpoint: cfg.Endpoint, Model: cfg.Model, KeySet: cfg.Key != "", Ready: cfg.Ready(), Saved: saved,
		DefaultEndpoint: s.cfg.LLMEndpoint, DefaultModel: s.cfg.LLMModel, DefaultKeySet: s.cfg.LLMKey != "",
	}
}

// putLLM saves endpoint, model and key. An empty key keeps the current one,
// unless the endpoint changes: a key is never sent to another host unasked.
func (s *Server) putLLM(c *gin.Context) {
	var in struct {
		Endpoint string `json:"endpoint"`
		Model    string `json:"model"`
		Key      string `json:"key"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		bad(c, err.Error())
		return
	}
	endpoint, err := llm.CheckEndpoint(in.Endpoint)
	if err != nil {
		bad(c, err.Error())
		return
	}
	model, key := strings.TrimSpace(in.Model), strings.TrimSpace(in.Key)
	if model == "" || len(model) > 200 || len(key) > 4096 {
		bad(c, "a model name is required")
		return
	}
	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()
	if key == "" {
		if cur := s.llmConfig(); cur.Endpoint == endpoint {
			key = cur.Key
		}
	}
	if key == "" {
		c.AbortWithStatusJSON(400, gin.H{"error": "an API key is required for this endpoint", "code": "llmKeyRequired"})
		return
	}
	if !s.saveSettings(c, map[string]*string{setLLMEndpoint: &endpoint, setLLMModel: &model, setLLMKey: &key}) {
		return
	}
	c.JSON(200, s.settingsBody())
}

// deleteLLM returns to the environment's LLM, if any.
func (s *Server) deleteLLM(c *gin.Context) {
	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()
	if !s.saveSettings(c, map[string]*string{setLLMEndpoint: nil, setLLMModel: nil, setLLMKey: nil}) {
		return
	}
	c.JSON(200, s.settingsBody())
}

// testLLM makes a tiny call with the LLM in effect.
func (s *Server) testLLM(c *gin.Context) {
	reply, err := s.llmClient.Chat(c, s.llmConfig(), "Reply with the single word OK.")
	if err != nil {
		llmFailed(c, err)
		return
	}
	reply = strings.TrimSpace(reply)
	if len(reply) > 40 {
		reply = reply[:40]
	}
	c.JSON(200, gin.H{"ok": true, "reply": reply})
}

func llmFailed(c *gin.Context, err error) {
	var e *llm.Error
	var mis *llm.ErrMisaligned
	switch {
	case errors.Is(err, llm.ErrNotConfigured):
		c.AbortWithStatusJSON(409, gin.H{"error": err.Error(), "code": "llmNotConfigured"})
	case errors.Is(err, llm.ErrRefused):
		c.AbortWithStatusJSON(422, gin.H{"error": err.Error(), "code": "llmRefused"})
	case errors.As(err, &mis):
		c.AbortWithStatusJSON(422, gin.H{"error": err.Error(), "code": "llmMisaligned", "count": mis.Want})
	case errors.As(err, &e):
		c.AbortWithStatusJSON(502, gin.H{"error": e.Msg, "code": "llmFailed"})
	default:
		c.AbortWithStatusJSON(504, gin.H{"error": "the LLM did not answer in time", "code": "llmTimeout"})
	}
}

// linesInput is lyric lines for the LLM. With promptOnly the answer is the
// prompt, to send to an AI by hand; with reply it is read from a reply pasted
// back. Otherwise the server asks the configured LLM.
type linesInput struct {
	Lines      []string `json:"lines"`
	PromptOnly bool     `json:"promptOnly"`
	Reply      *string  `json:"reply"`
}

// check answers the request itself when the lines cannot be sent.
func (in linesInput) check(c *gin.Context) bool {
	size := 0
	for _, l := range in.Lines {
		if strings.TrimSpace(l) == "" {
			bad(c, "every line needs text")
			return false
		}
		size += len(l)
	}
	if len(in.Lines) == 0 || len(in.Lines) > llm.MaxLines || size > llm.MaxChars {
		bad(c, "lines missing or too long")
		return false
	}
	return true
}

// answerLines answers with one text per lyric line. Nothing is saved: the
// client saves the result with its timing.
func (s *Server) answerLines(c *gin.Context, in linesInput, prompt string) {
	if in.PromptOnly {
		c.JSON(200, gin.H{"prompt": prompt})
		return
	}
	var lines []string
	var err error
	if in.Reply != nil {
		lines, err = llm.ParseReply(*in.Reply, len(in.Lines))
	} else {
		lines, err = s.llmClient.Lines(c, s.llmConfig(), prompt, len(in.Lines))
	}
	if err != nil {
		llmFailed(c, err)
		return
	}
	c.JSON(200, gin.H{"lines": lines})
}

// translateLines turns lyric lines into another language.
func (s *Server) translateLines(c *gin.Context) {
	var in struct {
		linesInput
		Lang         string `json:"lang"`
		LanguageName string `json:"languageName"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		bad(c, err.Error())
		return
	}
	lang := langtag.Normalize(in.Lang)
	if lang == "" || lang == langtag.Unknown {
		bad(c, "language tag required")
		return
	}
	if !in.check(c) {
		return
	}
	name := strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return -1
		}
		return r
	}, strings.TrimSpace(in.LanguageName))
	if name == "" || len([]rune(name)) > 60 {
		name = lang
	}
	s.answerLines(c, in.linesInput, llm.Prompt(in.Lines, lang, name))
}

// romanizeLines gives lyric lines in Latin letters, as they are sung.
func (s *Server) romanizeLines(c *gin.Context) {
	var in linesInput
	if err := c.ShouldBindJSON(&in); err != nil {
		bad(c, err.Error())
		return
	}
	if in.check(c) {
		s.answerLines(c, in, llm.RomanizePrompt(in.Lines))
	}
}
