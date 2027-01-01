package api

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"log"
	"slices"
	"strings"
	"unicode"

	"github.com/gin-gonic/gin"

	"liner/internal/langtag"
	"liner/internal/llm"
)

// Any number of LLMs can be saved, one of them the default. The environment's
// is one more, which cannot be edited here.
const (
	setLLMs       = "llmModels"  // JSON of []savedLLM, keys included
	setLLMDefault = "llmDefault" // an id

	// the only LLM, as earlier versions saved it; the first save here replaces it
	setLLMEndpoint = "llmEndpoint"
	setLLMModel    = "llmModel"
	setLLMKey      = "llmKey"

	// image models restore scans, see restore.go; saved like the LLMs
	setImageModels  = "imageModels"
	setImageDefault = "imageDefault"
)

// modelKind is what models are for. Each kind has its own list and default.
type modelKind struct{ list, def string }

var (
	textModels  = modelKind{setLLMs, setLLMDefault}
	imageModels = modelKind{setImageModels, setImageDefault}
)

const (
	envLLM  = "env"
	oldLLM  = "saved"
	maxLLMs = 20
)

type savedLLM struct {
	ID       string `json:"id"`
	Endpoint string `json:"endpoint"`
	Model    string `json:"model"`
	Key      string `json:"key"`
	// 0 when saved by an earlier version: the default
	Concurrency int `json:"concurrency,omitempty"`
}

func (m savedLLM) concurrency() int {
	if m.Concurrency < 1 {
		return llm.DefaultConcurrency
	}
	return min(m.Concurrency, llm.MaxConcurrency)
}

func (m savedLLM) config() llm.Config {
	return llm.Config{Endpoint: m.Endpoint, Model: m.Model, Key: m.Key, Concurrency: m.concurrency()}
}

// savedModels are the models of a kind saved in the settings.
func (s *Server) savedModels(kind modelKind) []savedLLM {
	var list []savedLLM
	if v, ok := s.saved.get(kind.list); ok {
		if err := json.Unmarshal([]byte(v), &list); err != nil {
			log.Printf("read the saved models: %v", err)
		}
		return list
	}
	if kind != textModels {
		return nil
	}
	if ep, ok := s.saved.get(setLLMEndpoint); ok {
		model, _ := s.saved.get(setLLMModel)
		key, _ := s.saved.get(setLLMKey)
		list = append(list, savedLLM{ID: oldLLM, Endpoint: ep, Model: model, Key: key})
	}
	return list
}

// models are the ones to choose from: the saved ones, then the environment's LLM.
func (s *Server) models(kind modelKind) []savedLLM {
	list := s.savedModels(kind)
	if kind != textModels {
		return list
	}
	env := savedLLM{envLLM, s.cfg.LLMEndpoint, s.cfg.LLMModel, s.cfg.LLMKey, s.cfg.LLMConcurrency}
	if env.config().Ready() {
		list = append(list, env)
	}
	return list
}

func findLLM(list []savedLLM, id string) int {
	return slices.IndexFunc(list, func(m savedLLM) bool { return m.ID == id })
}

// defaultModel is the chosen one, else the first. It has no id when there is none.
func (s *Server) defaultModel(kind modelKind) savedLLM {
	list := s.models(kind)
	id, _ := s.saved.get(kind.def)
	if i := findLLM(list, id); i >= 0 {
		return list[i]
	}
	if len(list) > 0 {
		return list[0]
	}
	return savedLLM{}
}

// llmConfig is the LLM with this id, or the default without one. It answers
// the request itself when the id is unknown.
func (s *Server) llmConfig(c *gin.Context, id string) (llm.Config, bool) {
	return s.modelConfig(c, textModels, id)
}

func (s *Server) modelConfig(c *gin.Context, kind modelKind, id string) (llm.Config, bool) {
	if id == "" {
		return s.defaultModel(kind).config(), true
	}
	list := s.models(kind)
	i := findLLM(list, id)
	if i < 0 {
		c.AbortWithStatusJSON(404, gin.H{"error": "this LLM is no longer there", "code": "llmUnknown"})
		return llm.Config{}, false
	}
	return list[i].config(), true
}

// llmView never includes the keys. Every LLM listed has one.
type llmView struct {
	Ready   bool           `json:"ready"`
	Default string         `json:"default"`
	Models  []llmModelView `json:"models"`
}

type llmModelView struct {
	ID       string `json:"id"`
	Endpoint string `json:"endpoint"`
	Model    string `json:"model"`
	Env      bool   `json:"env"` // from the environment
	// how many requests it gets at once
	Concurrency int `json:"concurrency"`
	// Upscale: an image model that can also just enlarge a scan
	Upscale bool `json:"upscale,omitempty"`
}

func (s *Server) modelsView(kind modelKind) llmView {
	def := s.defaultModel(kind)
	v := llmView{Ready: def.config().Ready(), Default: def.ID, Models: []llmModelView{}}
	for _, m := range s.models(kind) {
		v.Models = append(v.Models, llmModelView{
			ID: m.ID, Endpoint: m.Endpoint, Model: m.Model, Env: m.ID == envLLM, Concurrency: m.concurrency(),
			Upscale: kind == imageModels && llm.CanUpscale(m.config()),
		})
	}
	return v
}

func (s *Server) saveModels(c *gin.Context, kind modelKind, list []savedLLM, def *string) bool {
	data, _ := json.Marshal(list)
	v := string(data)
	values := map[string]*string{kind.list: &v, kind.def: def}
	if kind == textModels {
		values[setLLMEndpoint], values[setLLMModel], values[setLLMKey] = nil, nil, nil
	}
	return s.saveSettings(c, values)
}

func (s *Server) putLLM(c *gin.Context)               { s.putModel(c, textModels) }
func (s *Server) deleteLLM(c *gin.Context)            { s.deleteModel(c, textModels) }
func (s *Server) putDefaultLLM(c *gin.Context)        { s.putDefaultModel(c, textModels) }
func (s *Server) putImageModel(c *gin.Context)        { s.putModel(c, imageModels) }
func (s *Server) deleteImageModel(c *gin.Context)     { s.deleteModel(c, imageModels) }
func (s *Server) putDefaultImageModel(c *gin.Context) { s.putDefaultModel(c, imageModels) }

// putModel changes the model with the given id, or adds one without an id. An
// empty key takes the one saved for the same endpoint, also by a model of the
// other kind: a key is never sent to another host unasked.
func (s *Server) putModel(c *gin.Context, kind modelKind) {
	var in struct {
		ID       string `json:"id"`
		Endpoint string `json:"endpoint"`
		Model    string `json:"model"`
		Key      string `json:"key"`
		// without it the one saved stays
		Concurrency int `json:"concurrency"`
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
	if in.Concurrency < 0 || in.Concurrency > llm.MaxConcurrency {
		bad(c, "too many requests at once")
		return
	}
	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()
	def := s.defaultModel(kind).ID
	list := s.savedModels(kind)
	at := findLLM(list, in.ID)
	if in.ID != "" && at < 0 {
		c.AbortWithStatusJSON(404, gin.H{"error": "this LLM is no longer there", "code": "llmUnknown"})
		return
	}
	if key == "" && at >= 0 && list[at].Endpoint == endpoint {
		key = list[at].Key
	}
	if key == "" {
		all := slices.Concat(s.models(kind), s.models(textModels), s.models(imageModels))
		if i := slices.IndexFunc(all, func(m savedLLM) bool { return m.Endpoint == endpoint }); i >= 0 {
			key = all[i].Key
		}
	}
	if key == "" {
		c.AbortWithStatusJSON(400, gin.H{"error": "an API key is required for this endpoint", "code": "llmKeyRequired"})
		return
	}
	if at < 0 {
		if len(list) >= maxLLMs {
			bad(c, "too many LLMs")
			return
		}
		m := savedLLM{ID: rand.Text(), Endpoint: endpoint, Model: model, Key: key, Concurrency: in.Concurrency}
		list = append(list, m)
		// the first one saved replaces the environment's
		if len(list) == 1 {
			def = m.ID
		}
	} else {
		if in.Concurrency == 0 {
			in.Concurrency = list[at].Concurrency
		}
		list[at] = savedLLM{list[at].ID, endpoint, model, key, in.Concurrency}
	}
	if s.saveModels(c, kind, list, &def) {
		c.JSON(200, s.settingsBody())
	}
}

// deleteModel removes a saved model; the first one left takes over as the default.
func (s *Server) deleteModel(c *gin.Context, kind modelKind) {
	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()
	list := s.savedModels(kind)
	if i := findLLM(list, c.Param("id")); i >= 0 {
		var def *string
		if id := s.defaultModel(kind).ID; id != list[i].ID {
			def = &id
		}
		if !s.saveModels(c, kind, slices.Delete(list, i, i+1), def) {
			return
		}
	}
	c.JSON(200, s.settingsBody())
}

// putDefaultModel chooses the model used unless a request names another.
func (s *Server) putDefaultModel(c *gin.Context, kind modelKind) {
	var in struct {
		ID string `json:"id" binding:"required"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		bad(c, "id required")
		return
	}
	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()
	if _, ok := s.modelConfig(c, kind, in.ID); !ok {
		return
	}
	if s.saveSettings(c, map[string]*string{kind.def: &in.ID}) {
		c.JSON(200, s.settingsBody())
	}
}

// testLLM makes a tiny call with one LLM.
func (s *Server) testLLM(c *gin.Context) {
	cfg, ok := s.llmConfig(c, c.Param("id"))
	if !ok {
		return
	}
	reply, err := s.llmClient.Chat(c.Request.Context(), cfg, "Reply with the single word OK.")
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

// testImageModel only asks whether the model is there: making a picture costs money.
func (s *Server) testImageModel(c *gin.Context) {
	cfg, ok := s.modelConfig(c, imageModels, c.Param("id"))
	if !ok {
		return
	}
	if err := s.llmClient.CheckImageModel(c.Request.Context(), cfg); err != nil {
		llmFailed(c, err)
		return
	}
	c.JSON(200, gin.H{"ok": true})
}

func llmFailed(c *gin.Context, err error) {
	var e *llm.Error
	var mis *llm.ErrMisaligned
	switch {
	case errors.Is(err, llm.ErrNotConfigured):
		c.AbortWithStatusJSON(409, gin.H{"error": err.Error(), "code": "llmNotConfigured"})
	case errors.Is(err, llm.ErrRefused):
		c.AbortWithStatusJSON(422, gin.H{"error": err.Error(), "code": "llmRefused"})
	case errors.Is(err, errDigestEmpty):
		c.AbortWithStatusJSON(422, gin.H{"error": err.Error(), "code": "digestEmpty"})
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
// back. Otherwise the server asks the LLM with id Model, or the default one; in
// the Background the answer is a job to ask for with llmJobState.
type linesInput struct {
	Lines      []string `json:"lines"`
	PromptOnly bool     `json:"promptOnly"`
	Reply      *string  `json:"reply"`
	Model      string   `json:"model"`
	Background bool     `json:"background"`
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
		cfg, ok := s.llmConfig(c, in.Model)
		if !ok {
			return
		}
		if in.Background {
			id := s.llmJobs.start(func(ctx context.Context) ([]string, error) {
				return s.llmClient.Lines(ctx, cfg, prompt, len(in.Lines))
			})
			c.JSON(202, gin.H{"job": id})
			return
		}
		lines, err = s.llmClient.Lines(c.Request.Context(), cfg, prompt, len(in.Lines))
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
